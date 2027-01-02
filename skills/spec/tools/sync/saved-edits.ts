import { copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitFailureReason, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { parsePorcelainZ } from "../core/git-status";
import { NOTHING_ELSE, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import type { RunOptions } from "../core/run";
import { isJournalPath } from "../core/spec-folders";
import type { Held } from "../sessions/saved-edits-rules";
import { savedMessage, savedRef, type Copy, type During, type LeftOut, type OwnCopy, type Place, type SavedCopy } from "../sessions/saved-copy";
import { ADDED_LINES, KEPT_BY_LFS, secretsAdded } from "./added-lines";
import { changedBetween } from "./left-copies";
import { blobReader, commitsToSend, emptyTree, heldCommit, newestOnOrigin, whyHeld } from "./outgoing-commits";

// Copies the unsaved work of a folder to a ref of its own. The folder, its index and its branch are only read.

// GitHub turns down a push with a file over 100 MB, and the whole copy with it.
const LARGEST_FILE = 20 * 1024 * 1024;
const MOST_BYTES = 100 * 1024 * 1024;
const PUSH: Omit<RunOptions, "cwd"> = { timeoutMs: 60_000, env: { GIT_TERMINAL_PROMPT: "0" } };

export interface FolderLook {
  head: string;
  branch?: string;
  // Without the journals, which stay here.
  edited: string[];
  journals?: string[];
  // Commits that origin doesn't have.
  ahead: number;
  during?: During;
  // The commit among them that nothing pushes by itself.
  held?: Held;
}

export function lookAtFolder(git: Git): Result<FolderLook> {
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]);
  if (status.code !== 0) return { ok: false, reason: `git status failed: ${gitFailureReason(status.stderr) || `exit ${status.code}`}` };
  const branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]), ahead = commitsToSend(git, head.value);
  if (!ahead.ok) return ahead;
  const paths = parsePorcelainZ(status.stdout), journals = paths.filter(isJournalPath);
  const held = ahead.value === 0 ? { ok: true as const, value: undefined } : heldCommit(git, [head.value]), during = underWay(git);
  if (!held.ok) return held;
  return { ok: true, value: { head: head.value, edited: paths.filter((path) => !isJournalPath(path)), ahead: ahead.value, ...(journals.length && { journals }), ...(branch.ok && branch.value && { branch: branch.value }),
    ...(during && { during: during.what }), ...(held.value && { held: whyHeld(held.value) }) } };
}

const UNFINISHED: readonly [During, marker: string, other?: string][] = [
  ["rebase", "rebase-merge", "rebase-merge/orig-head"], ["rebase", "rebase-apply", "rebase-apply/orig-head"],
  ["merge", "MERGE_HEAD", "MERGE_HEAD"], ["cherry-pick", "CHERRY_PICK_HEAD"], ["revert", "REVERT_HEAD"],
];

// Where Git keeps the edits it took out of the folder until that is finished (--autostash).
const PUT_ASIDE = ["rebase-merge/autostash", "rebase-apply/autostash", "MERGE_AUTOSTASH"];

// `other`: work that HEAD doesn't lead to at that moment. `hasPutAside`: edits that the folder doesn't show either.
function underWay(git: Git): { what: During; other?: string; hasPutAside: boolean } | undefined {
  const at = git.out(["rev-parse", "--path-format=absolute", "--git-dir"]);
  const found = at.ok ? UNFINISHED.find(([, marker]) => existsSync(join(at.value, marker))) : undefined;
  if (!at.ok || !found) return undefined;
  const [what, , file] = found, other = file && git.out(["rev-parse", "--verify", "-q", file === "MERGE_HEAD" ? file : `${readTextIfExists(join(at.value, file))?.trim()}^{commit}`]);
  return { what, hasPutAside: PUT_ASIDE.some((file) => existsSync(join(at.value, file))), ...(other && other.ok && other.value && { other: other.value }) };
}

export type CopyOutcome =
  | { kind: "saved"; copy: Copy }
  | { kind: "same"; copy: Copy }
  | { kind: "nothing" }
  | Elsewhere
  // `declined`: the remote answered no, and would again. `failed`: it never got that far.
  | { kind: "offline" | "declined" | "failed"; reason: string };

export interface Copying extends Place {
  by: Omit<SavedCopy, "files" | "commits" | "leftOut" | "during">;
  // What this folder sent last, and the one that was set aside before it.
  last?: Copy;
  after?: string;
}

export function saveCopy(git: Git, { spec, phase, by, last, after }: Copying): CopyOutcome {
  const scratch = mkdtempSync(join(tmpdir(), "spec-saved-"));
  try {
    const built = build(git, by.cwd, join(scratch, "index"));
    if (!built.ok) return { kind: "failed", reason: built.reason };
    const { tree, parents, files, commits, leftOut, during } = built.value, shape = { tree, parents: parents.join(" "), leftOut };
    if (!files && !commits && !leftOut.length && !during) return { kind: "nothing" };
    if (last && JSON.stringify([last.tree, last.parents, last.leftOut]) === JSON.stringify([shape.tree, shape.parents, leftOut])) return { kind: "same", copy: last };
    const message = savedMessage({ spec, phase }, { ...by, files, commits, leftOut, ...(during && { during }) });
    const commit = git.out(["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-F", "-"], { stdin: message });
    if (!commit.ok) return { kind: "failed", reason: commit.reason };
    const ref = last?.ref ?? savedRef({ spec, phase }, by, after), pushed = pushOver(git, ref, last?.sha, commit.value);
    return pushed.kind === "pushed" ? { kind: "saved", copy: { ...shape, ref, sha: commit.value, ...(by.made && { made: by.made }) } } : pushed;
  } catch (cause) {
    return { kind: "failed", reason: cause instanceof Error ? cause.message : String(cause) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export const forgetCopy = (git: Git, { ref, sha }: OwnCopy) => pushOver(git, ref, sha, "");

// The ref has something else than was sent last: an answer got lost, or the hub. Absent: it is gone.
interface Elsewhere { kind: "elsewhere"; ref: string; sha?: string }

export type Pushed = { kind: "pushed" } | { kind: "offline" | "declined"; reason: string } | Elsewhere;

// Replaces or deletes exactly the copy that was sent last. Another one can be the only one that has somebody's edits.
function pushOver(git: Git, ref: string, last = "", sha: string): Pushed {
  const result = networkGit(git).run(["push", "--porcelain", "--no-verify", ...NOTHING_ELSE, `--force-with-lease=${ref}:${last}`, "origin", `${sha}:${ref}`], PUSH);
  const outcome = pushOutcome(result, ref);
  if (outcome.kind === "pushed") return { kind: "pushed" };
  if (outcome.kind === "failed") return { kind: "declined", reason: outcome.reason };
  if (outcome.kind === "offline") return outcome;
  const listed = networkGit(git).out(["ls-remote", "origin", ref], PUSH);
  if (!listed.ok) return { kind: "offline", reason: listed.reason };
  const found = listed.value.split("\t")[0] ?? "";
  if (found === sha) return { kind: "pushed" };
  return found === last ? { kind: "declined", reason: "the remote doesn't accept it" } : { kind: "elsewhere", ref, ...(found && { sha: found }) };
}

interface Built { tree: string; parents: string[]; files: number; commits: number; leftOut: LeftOut[]; during?: During }

function build(git: Git, cwd: string, index: string): Result<Built> {
  const look = lookAtFolder(git);
  if (!look.ok) return look;
  const { head, edited, ahead, held } = look.value, during = underWay(git), other = during?.other && during.other !== head ? [during.other] : [];
  // A copy made now would replace the only one that has them.
  if (during?.hasPutAside) return { ok: false, reason: `Git put your edits aside for a ${during.what} that isn't finished (autostash). Once it is, they are copied again` };
  // An unfinished merge or rebase leads to commits that were not looked at yet.
  const hidden = other.length && !held ? heldCommit(git, other) : { ok: true as const, value: held };
  if (!hidden.ok) return hidden;
  // Commits travel along. Next to one that is held, everything is compared with what origin has.
  const base = hidden.value ? newestOnOrigin(git, head) : { ok: true as const, value: head };
  if (!base.ok) return base;
  const parents = hidden.value ? [base.value].filter(Boolean) : [head, ...other];
  const added = addAll(git, cwd, index, edited);
  if (!added.ok) return added;
  const filtered = withoutSecrets(git, index, base.value);
  if (!filtered.ok) return filtered;
  const { tree } = filtered.value, leftOut = [...added.value, ...filtered.value.leftOut.filter(({ path }) => !added.value.some((each) => each.path === path))];
  const changed = changedBetween(git, parents[0] ?? emptyTree(git), tree);
  if (!changed.ok) return changed;
  return { ok: true, value: { tree, parents, files: changed.value.length, commits: hidden.value ? 0 : ahead, leftOut, ...(during && { during: during.what }) } };
}

// Puts the folder into an index of its own. Answers with what isn't in it.
function addAll(git: Git, cwd: string, index: string, edited: readonly string[]): Result<LeftOut[]> {
  const real = git.out(["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (!real.ok) return real;
  if (existsSync(real.value)) copyFileSync(real.value, index);
  const sizes = edited.map((path) => {
    const entry = lstatSync(join(cwd, path), { throwIfNoEntry: false });
    // Git names a folder only when it is a repository, new or a submodule.
    return { path, size: entry?.size ?? 0, isRepository: !!entry?.isDirectory() };
  });
  const leftOut = sizes.flatMap(({ path, size, isRepository }) => isRepository ? [{ path, why: "is a repository of its own" }] : size > LARGEST_FILE ? [{ path, why: TOO_LARGE }] : []);
  const total = sizes.reduce((sum, { path, size }) => leftOut.some((each) => each.path === path) ? sum : sum + size, 0);
  if (total > MOST_BYTES) return { ok: false, reason: `the edits are ${Math.round(total / 1024 / 1024)} MB together, and at most ${MOST_BYTES / 1024 / 1024} are copied` };
  const env = { GIT_INDEX_FILE: index };
  const added = git.run(["add", "-A", "--ignore-errors", "--pathspec-from-file=-", "--pathspec-file-nul"], { env, stdin: [".", ...leftOut.map(({ path }) => `:(exclude,top,literal)${path.replace(/\/$/, "")}`)].join("\0") });
  if (added.code === 0) return { ok: true, value: leftOut };
  const missing = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"], { env });
  const unread = missing.code === 0 ? missing.stdout.split("\0").filter((entry) => entry.length > 3 && entry[1] !== " ").map((entry) => entry.slice(3)) : [], missed = unread.filter((path) => !isJournalPath(path) && !leftOut.some((each) => each.path === path));
  if (added.code !== 1 || !unread.length) return { ok: false, reason: `git add failed: ${gitFailureReason(added.stderr) || `exit ${added.code}`}` };
  return { ok: true, value: [...leftOut, ...missed.map((path) => ({ path, why: "can't be read" }))] };
}

const TOO_LARGE = "is over 20 MB";

// Whatever may not go gets the version of `base` back, or none.
function withoutSecrets(git: Git, index: string, base: string): Result<{ tree: string; leftOut: LeftOut[] }> {
  const env = { GIT_INDEX_FILE: index }, whole = git.out(["write-tree"], { env });
  if (!whole.ok) return whole;
  const from = base || emptyTree(git), raw = git.run(["diff-tree", "-r", "--raw", "--no-abbrev", "--no-renames", "-z", from, whole.value]);
  const patch = git.run(["-c", "core.quotePath=false", "diff", ...ADDED_LINES, from, whole.value, "--"]);
  if (raw.code !== 0 || patch.code !== 0) return { ok: false, reason: `git diff failed: ${gitFailureReason(raw.stderr || patch.stderr)}` };
  const fields = raw.stdout.split("\0"), entries: { path: string; was: string; now: string; sha: string; isNew: boolean }[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [was = "", now = "", old = "", sha = "", status = ""] = fields[at]!.slice(1).split(" ");
    entries.push({ path: fields[at + 1]!, was: `${was} ${old}`, now, sha, isNew: status === "A" });
  }
  const paths = entries.map(({ path }) => path).join("\0"), why = new Map<string, LeftOut>(secretsAdded(patch.stdout, { blob: blobReader(git), isCommitted: false }).map((each) => [each.path, each]));
  const note = (path: string, reason: string) => { if (!why.has(path)) why.set(path, { path, why: reason }); };
  const asked = [git.run(["ls-files", "-z", "--cached", "--ignored", "--exclude-standard"], { env }), git.run(["check-attr", "-z", "--stdin", "filter"], { stdin: paths }),
    git.run(["cat-file", "--batch-check=%(objectsize)"], { stdin: entries.map(({ sha }) => `${sha}\n`).join("") })] as const;
  const failed = asked.find(({ code }) => code !== 0);
  if (failed) return { ok: false, reason: `the edits could not be checked: ${gitFailureReason(failed.stderr) || `exit ${failed.code}`}` };
  const [ignored, filters, sizes] = [asked[0].stdout.split("\0"), asked[1].stdout.split("\0"), asked[2].stdout.split("\n")];
  for (const [at, { path, now, isNew }] of entries.entries()) {
    if (isNew && ignored.includes(path)) note(path, "is ignored");
    if (now === "160000") note(path, "is a repository of its own");
    if (filters[at * 3 + 2] === "lfs") note(path, KEPT_BY_LFS);
    if (Number(sizes[at]) > LARGEST_FILE) note(path, TOO_LARGE);
  }
  // A journal goes without a word, because everybody can read the message.
  const back = entries.filter(({ path }) => why.has(path) || isJournalPath(path)), known = new Set(entries.map(({ path }) => path));
  // A name that can't be matched is no reason to send its content.
  const unknown = [...why.keys()].find((path) => !known.has(path));
  if (unknown !== undefined) return { ok: false, reason: `${JSON.stringify(unknown)} has a name that can't be checked` };
  if (!back.length) return { ok: true, value: { tree: whole.value, leftOut: [] } };
  const reset = git.out(["update-index", "-z", "--index-info"], { env, stdin: back.map(({ path, was }) => `${was}\t${path}\0`).join("") });
  const tree = reset.ok ? git.out(["write-tree"], { env }) : reset;
  return tree.ok ? { ok: true, value: { tree: tree.value, leftOut: back.flatMap(({ path }) => isJournalPath(path) ? [] : why.get(path) ?? []) } } : tree;
}
