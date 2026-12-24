import { copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitFailureReason, type Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import { pushDeclined, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import type { RunOptions } from "../core/run";
import { HELD_COMMITS } from "../publish/held-commits";
import { savedMessage, savedRef, type During, type LeftOut, type Place, type SavedCopy } from "../sessions/saved-copy";
import { ADDED_LINES, secretsAdded, type Secret } from "./added-lines";

// Copies the unsaved work of a folder to a ref of its own. The folder, its index and its branch are only read.

// GitHub turns down a push with a file over 100 MB, and the whole copy with it.
const LARGEST_FILE = 20 * 1024 * 1024;
const MOST_BYTES = 100 * 1024 * 1024;
const PUSH: Omit<RunOptions, "cwd"> = { timeoutMs: 60_000, env: { GIT_TERMINAL_PROMPT: "0" } };
// What some branch of the remote has, as far as this clone knows.
const NOT_ON_REMOTE = ["--not", "--remotes", HELD_COMMITS] as const;

export interface FolderLook {
  head: string;
  branch?: string;
  edited: string[];
  ahead: number;
  during?: During;
  // In a commit that the remote doesn't have. Nothing pushes such a commit by itself.
  secret?: Secret & { commit: string };
}

export function lookAtFolder(git: Git): Result<FolderLook> {
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return head;
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]);
  if (status.code !== 0) return { ok: false, reason: `git status failed: ${gitFailureReason(status.stderr) || `exit ${status.code}`}` };
  const branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]), ahead = git.out(["rev-list", "--count", "HEAD", ...NOT_ON_REMOTE]);
  if (!ahead.ok) return ahead;
  const secret = ahead.value === "0" ? { ok: true as const, value: undefined } : secretCommit(git, ["HEAD"]), during = underWay(git);
  if (!secret.ok) return secret;
  return { ok: true, value: { head: head.value, edited: parsePorcelainZ(status.stdout), ahead: Number(ahead.value), ...(branch.ok && branch.value && { branch: branch.value }),
    ...(during && { during: during.what }), ...(secret.value && { secret: secret.value }) } };
}

// The first key in commits that the remote doesn't have, also one that a later commit takes out again.
export function secretCommit(git: Git, tips: readonly string[]): Result<FolderLook["secret"]> {
  const log = git.run(["-c", "core.quotePath=false", "log", "--format=%x00%H", "--diff-merges=remerge", ...ADDED_LINES, ...tips, ...NOT_ON_REMOTE, "--"]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  for (const each of log.stdout.split(/^\0/m)) {
    const [secret] = secretsAdded(each);
    if (secret) return { ok: true, value: { ...secret, commit: each.slice(0, 40) } };
  }
  return { ok: true, value: undefined };
}

const UNFINISHED: readonly [During, marker: string, other?: string][] = [
  ["rebase", "rebase-merge", "rebase-merge/orig-head"], ["rebase", "rebase-apply", "rebase-apply/orig-head"],
  ["merge", "MERGE_HEAD", "MERGE_HEAD"], ["cherry-pick", "CHERRY_PICK_HEAD"], ["revert", "REVERT_HEAD"],
];

// `other`: work that HEAD doesn't lead to at that moment.
function underWay(git: Git): { what: During; other?: string } | undefined {
  const at = git.out(["rev-parse", "--path-format=absolute", "--git-dir"]);
  const found = at.ok ? UNFINISHED.find(([, marker]) => existsSync(join(at.value, marker))) : undefined;
  if (!at.ok || !found) return undefined;
  const [what, , file] = found, other = file && git.out(["rev-parse", "--verify", "-q", file === "MERGE_HEAD" ? file : `${readTextIfExists(join(at.value, file))?.trim()}^{commit}`]);
  return { what, ...(other && other.ok && other.value && { other: other.value }) };
}

export interface Copy { sha: string; tree: string; parents: string; leftOut: readonly LeftOut[] }
export type CopyOutcome =
  | { kind: "saved" | "same"; copy: Copy }
  | { kind: "nothing" }
  // `declined`: the remote answered no, and would again. `failed`: it never got that far.
  | { kind: "offline" | "declined" | "failed"; reason: string };

export interface Copying extends Place {
  by: Omit<SavedCopy, "files" | "commits" | "leftOut" | "during">;
  // What this folder sent last.
  last?: Copy;
}

export function saveCopy(git: Git, { spec, phase, by, last }: Copying): CopyOutcome {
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
    const pushed = pushOver(git, savedRef({ spec, phase }, by), last?.sha, commit.value);
    return pushed.kind === "pushed" ? { kind: "saved", copy: { ...shape, sha: commit.value } } : pushed;
  } catch (cause) {
    return { kind: "failed", reason: cause instanceof Error ? cause.message : String(cause) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export const forgetCopy = (git: Git, ref: string, sha: string) => pushOver(git, ref, sha, "");

type Pushed = { kind: "pushed" } | { kind: "offline" | "declined"; reason: string };

// The ref belongs to this folder alone. So when it isn't where it was left, this computer has forgotten what it sent.
function pushOver(git: Git, ref: string, last: string | undefined, sha: string): Pushed {
  let there = last ?? "";
  for (let attempt = 0; ; attempt++) {
    const result = git.run(["push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no", `--force-with-lease=${ref}:${there}`, "origin", `${sha}:${ref}`], PUSH);
    const declined = pushDeclined(result, ref), outcome = pushOutcome(result, ref);
    if (outcome.kind === "pushed") return { kind: "pushed" };
    if (declined !== undefined) return { kind: "declined", reason: declined };
    if (outcome.kind === "offline") return outcome;
    const listed = git.out(["ls-remote", "origin", ref], PUSH);
    if (!listed.ok) return { kind: "offline", reason: listed.reason };
    const found = listed.value.split("\t")[0] ?? "";
    if (found === sha) return { kind: "pushed" };
    if (attempt || found === there) return { kind: "declined", reason: "the remote doesn't accept it" };
    there = found;
  }
}

interface Built { tree: string; parents: string[]; files: number; commits: number; leftOut: LeftOut[]; during?: During }

function build(git: Git, cwd: string, index: string): Result<Built> {
  const look = lookAtFolder(git);
  if (!look.ok) return look;
  const { head, edited, ahead } = look.value, during = underWay(git), other = during?.other && during.other !== head ? [during.other] : [];
  // An unfinished merge or rebase leads to commits that were not looked at yet.
  const hidden = other.length && !look.value.secret ? secretCommit(git, other) : { ok: true as const, value: look.value.secret };
  if (!hidden.ok) return hidden;
  const base = ahead ? remoteAncestor(git) : { ok: true as const, value: head };
  if (!base.ok) return base;
  const parents = hidden.value ? [base.value].filter(Boolean) : [head, ...other];
  const added = addAll(git, cwd, index, edited);
  if (!added.ok) return added;
  const filtered = withoutSecrets(git, index, base.value);
  if (!filtered.ok) return filtered;
  const { tree } = filtered.value, leftOut = [...added.value, ...filtered.value.leftOut.filter(({ path }) => !added.value.some((each) => each.path === path))];
  const changed = git.out(["diff-tree", "-r", "--name-only", "--no-renames", "-z", parents[0] ?? emptyTree(git), tree]);
  if (!changed.ok) return changed;
  return { ok: true, value: { tree, parents, files: changed.value.split("\0").filter(Boolean).length, commits: hidden.value ? 0 : ahead, leftOut, ...(during && { during: during.what }) } };
}

const emptyTree = (git: Git): string => {
  const made = git.out(["mktree"], { stdin: "" });
  return made.ok ? made.value : "";
};

// The newest commit of this branch that the remote has. Empty: it has none of them.
function remoteAncestor(git: Git): Result<string> {
  const oldest = git.out(["rev-list", "--first-parent", "HEAD", ...NOT_ON_REMOTE]);
  if (!oldest.ok || !oldest.value) return oldest.ok ? git.out(["rev-parse", "HEAD"]) : oldest;
  const parent = git.run(["rev-parse", "--verify", "-q", `${oldest.value.split("\n").at(-1)}^`]);
  return { ok: true, value: parent.code === 0 ? parent.stdout.trim() : "" };
}

// Puts the folder into an index of its own. Answers with what isn't in it.
function addAll(git: Git, cwd: string, index: string, edited: readonly string[]): Result<LeftOut[]> {
  const real = git.out(["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (!real.ok) return real;
  if (existsSync(real.value)) copyFileSync(real.value, index);
  const sizes = edited.map((path) => ({ path, size: lstatSync(join(cwd, path), { throwIfNoEntry: false })?.size ?? 0 }));
  const leftOut = sizes.flatMap(({ path, size }) => path.endsWith("/") ? [{ path, why: "is a repository of its own" }] : size > LARGEST_FILE ? [{ path, why: TOO_LARGE }] : []);
  const total = sizes.reduce((sum, { path, size }) => leftOut.some((each) => each.path === path) ? sum : sum + size, 0);
  if (total > MOST_BYTES) return { ok: false, reason: `the edits are ${Math.round(total / 1024 / 1024)} MB together, and at most ${MOST_BYTES / 1024 / 1024} are copied` };
  const env = { GIT_INDEX_FILE: index };
  const added = git.run(["add", "-A", "--ignore-errors", "--pathspec-from-file=-", "--pathspec-file-nul"], { env, stdin: [".", ...leftOut.map(({ path }) => `:(exclude,top,literal)${path.replace(/\/$/, "")}`)].join("\0") });
  if (added.code === 0) return { ok: true, value: leftOut };
  const missing = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"], { env });
  const unread = missing.code === 0 ? missing.stdout.split("\0").filter((entry) => entry.length > 3 && entry[1] !== " ").map((entry) => entry.slice(3)) : [];
  if (added.code !== 1 || !unread.length) return { ok: false, reason: `git add failed: ${gitFailureReason(added.stderr) || `exit ${added.code}`}` };
  return { ok: true, value: [...leftOut, ...unread.filter((path) => !leftOut.some((each) => each.path === path)).map((path) => ({ path, why: "can't be read" }))] };
}

const TOO_LARGE = "is over 20 MB";

// Compared with what the remote has. Whatever may not go gets that version back, or none.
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
  const paths = entries.map(({ path }) => path).join("\0"), why = new Map(secretsAdded(patch.stdout).map((secret) => [secret.path, secret.why]));
  const note = (path: string, reason: string) => { if (!why.has(path)) why.set(path, reason); };
  const ignored = git.run(["ls-files", "-z", "--cached", "--ignored", "--exclude-standard"], { env }).stdout.split("\0");
  const filters = git.run(["check-attr", "-z", "--stdin", "filter"], { stdin: paths }).stdout.split("\0");
  const sizes = git.run(["cat-file", "--batch-check=%(objectsize)"], { stdin: entries.map(({ sha }) => `${sha}\n`).join("") }).stdout.split("\n");
  for (const [at, { path, now, isNew }] of entries.entries()) {
    if (isNew && ignored.includes(path)) note(path, "is ignored");
    if (now === "160000") note(path, "is a repository of its own");
    if (filters[at * 3 + 2] === "lfs") note(path, "is kept by Git LFS");
    if (Number(sizes[at]) > LARGEST_FILE) note(path, TOO_LARGE);
  }
  const back = entries.filter(({ path }) => why.has(path)), known = new Set(entries.map(({ path }) => path));
  // A name that can't be matched is no reason to send its content.
  const unknown = [...why.keys()].find((path) => !known.has(path));
  if (unknown !== undefined) return { ok: false, reason: `${JSON.stringify(unknown)} has a name that can't be checked` };
  if (!back.length) return { ok: true, value: { tree: whole.value, leftOut: [] } };
  const reset = git.out(["update-index", "-z", "--index-info"], { env, stdin: back.map(({ path, was }) => `${was}\t${path}\0`).join("") });
  const tree = reset.ok ? git.out(["write-tree"], { env }) : reset;
  return tree.ok ? { ok: true, value: { tree: tree.value, leftOut: back.map(({ path }) => ({ path, why: why.get(path)! })) } } : tree;
}
