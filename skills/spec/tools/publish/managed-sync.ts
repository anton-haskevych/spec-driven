import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import type { PickupTarget } from "../commands/managed-pickup-plan";
import type { Git } from "../core/git";
import { mergeTreeOutcome } from "../core/merge-tree";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { uncommittedPaths } from "../workspaces/changes";
import { commitOnto } from "./commit-onto";
import type { HandoffRequest } from "./managed-handoff";
import { buildSnapshot, pendingSpecDocs } from "./snapshot";

export type SyncRequest = HandoffRequest & { docs: "main"; main: string };

const IN_PROGRESS = ["rebase-apply", "rebase-merge", "BISECT_START", "BISECT_LOG", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"];

export function syncCheckout(git: Git, dir: string, request: SyncRequest): boolean {
  const branch = request.expected.local?.claim.branch;
  return !!branch && cleanSyncCheckout(git, dir, { branch, head: request.head });
}

export function cleanSyncCheckout(git: Git, dir: string, request: Pick<PickupTarget, "head" | "branch">): boolean {
  const ref = "refs/heads/" + request.branch;
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "--no-recurse", "-q", "HEAD"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const metadata = git.out(["rev-parse", "--absolute-git-dir"]);
  const status = git.run(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
    "status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
  return root.ok && root.value === dir && head.ok && head.value === request.head && branch.ok && branch.value === ref &&
    metadata.ok && !IN_PROGRESS.some((file) => lstatSync(join(metadata.value, file), { throwIfNoEntry: false })) &&
    git.run(["symbolic-ref", "-q", ref]).code === 1 && verifiedIndexForRemoval(git) &&
    status.code === 0 && !status.stdout && !status.stderr;
}

function sameDocs(git: Git, request: SyncRequest, specDir: string): boolean {
  const { main, head } = request;
  const policy = git.out(["--no-replace-objects", "show", main + ":" + SETTINGS_FILE]);
  if (!policy.ok) return false;
  const { settings, problems } = parseSettings(policy.value);
  if (problems.length || settings.docs !== "main" || (request.plan.kind === "joined" && !settings.board.record)) return false;
  const base = git.out(["--no-replace-objects", "merge-base", "--all", head, main]);
  if (!base.ok || !validClaimSha(base.value)) return false;
  const diff = ["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", "--no-ext-diff", "--ignore-submodules=none"];
  return git.run([...diff, main, head, "--", specDir, SETTINGS_FILE]).code === 0 &&
    git.run([...diff, base.value, main, "--", specDir]).code === 1;
}

function scopedHistory(git: Git, request: Pick<SyncRequest, "main" | "head">, specDir: string): boolean {
  const { main, head } = request;
  const scoped = (range: string, incoming: boolean) => {
    const log = git.run(["--no-replace-objects", "log", "--root", "--diff-merges=separate",
      "--no-renames", "--format=", "--name-only", "-z", "--ignore-submodules=none", range]);
    return !log.code && !log.stderr && log.stdout.split("\0").every((path) =>
      !path || path.startsWith(specDir) || (!incoming && !isSpecDocPath(path)));
  };
  return scoped(head + ".." + main, true) && scoped(main + ".." + head, false);
}

function syncMerge(git: Git, head: string, main: string) {
  return mergeTreeOutcome(git.run(["--no-replace-objects", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", head, main]));
}

export function prepareSync(git: Git, request: SyncRequest, specDir: string): Result<string> & { local?: LocalSyncWork } {
  const { main, head, spec } = request;
  if (!sameDocs(git, request, specDir) || !scopedHistory(git, request, specDir)) {
    const branch = request.expected.local?.claim.branch;
    const local = branch && localSyncWork(git, { ...request, branch });
    return { ok: false, reason: "sync requires identical published spec docs and scoped history", ...(local && { local }) };
  }
  const merged = syncMerge(git, head, main);
  const tree = git.out(["--no-replace-objects", "rev-parse", "--verify", head + "^{tree}"]);
  if (merged.kind !== "clean" || !tree.ok || !validClaimSha(tree.value) || merged.tree !== tree.value)
    return { ok: false, reason: "sync would change the feature tree or require conflict resolution" };
  return git.out(["--no-replace-objects", "commit-tree", tree.value, "-p", head, "-p", main, "-m", "docs(spec): sync published " + spec]);
}

type Location = Pick<PickupTarget, "spec" | "phase" | "branch">;
export interface LocalSyncWork {
  committed: string[];
  working: string[];
  deleted: string[];
  ref: string;
  resolution?: string;
  comparisonUnavailable?: true;
}

function resolutionRef({ spec, phase, branch }: Location) {
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([spec, phase, branch]), "hex");
  return "refs/spec-driven/resolutions/" + key;
}

export function localSyncWork(git: Git, target: Location & { main: string }): LocalSyncWork | undefined {
  const ref = resolutionRef(target);
  const saved = git.run(["for-each-ref", "--format=%(objectname) %(objecttype) %(symref)", ref]);
  const branch = git.out(["symbolic-ref", "--no-recurse", "-q", "HEAD"]);
  if (!branch.ok || branch.value !== "refs/heads/" + target.branch || saved.code || saved.stderr) return;
  const resolution = saved.stdout.split(" ")[0];
  if (saved.stdout && (!resolution || !validClaimSha(resolution) || saved.stdout !== resolution + " commit \n")) return;
  const changes = validClaimSha(target.main) && pendingSpecDocs(git, target.main);
  const working = uncommittedPaths(git);
  if (!working.ok) return;
  const evidence = { ref, working: working.value, ...(resolution && { resolution }) };
  if (!changes || !changes.ok) return { ...evidence, comparisonUnavailable: true, committed: [], deleted: [] };
  return { ...evidence, committed: changes.value.publish, deleted: changes.value.deleted };
}

export interface DocsConflict {
  target: PickupTarget;
  head: string;
  main: string;
  path: string;
  text: string;
}

export function validResolution(text: string) {
  return typeof text === "string" && Buffer.byteLength(text) <= 65536 && !!text.trim() && !text.includes("\0") && Buffer.from(text).toString() === text
    && !/^(?:<{7}|={7}|>{7}|\|{7})/m.test(text);
}

function changes(git: Git, from: string, to: string) {
  const diff = git.run(["--no-replace-objects", "diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", from, to]);
  return !diff.code && !diff.stderr ? diff.stdout : undefined;
}

function regularBlob(git: Git, revision: string, path: string) {
  const entry = git.run(["--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", revision, "--", path]);
  const id = entry.stdout.slice("100644 blob ".length).split("\t")[0];
  if (!entry.code && !entry.stderr && id && validClaimSha(id) && entry.stdout === "100644 blob " + id + "\t" + path + "\0") return id;
}

function conflictText(git: Git, id: string) {
  const size = git.out(["--no-replace-objects", "cat-file", "-s", id]);
  if (!size.ok || !/^\d+$/.test(size.value) || Number(size.value) > 65536) return;
  const body = git.run(["--no-replace-objects", "cat-file", "blob", id]);
  if (body.code || body.stderr || body.stdout.includes("\0") || Buffer.byteLength(body.stdout) !== Number(size.value)) return;
  const hash = git.out(["hash-object", "--stdin"], { stdin: body.stdout });
  if (hash.ok && hash.value === id) return body.stdout;
}

export function inspectConflict(git: Git, request: DocsConflict, specDir: string) {
  const { head, main, target, path, text } = request;
  if (typeof path !== "string" || !validResolution(text) || !validClaimSha(head) || !validClaimSha(main) || !validClaimSha(target.head)
    || !isSpecDocPath(specDir) || !path.startsWith(specDir) || !path.endsWith(".md") || Array.from(path).some(c => c < " ")
    || !scopedHistory(git, request, specDir)) return;
  const base = git.out(["--no-replace-objects", "merge-base", "--all", head, main]);
  if (!base.ok || !validClaimSha(base.value) || changes(git, base.value, main) !== path + "\0"
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", base.value, target.head]).ok) return;
  const local = localSyncWork(git, { ...target, main });
  if (!local || local.comparisonUnavailable || local.resolution || local.working.length || local.deleted.length || !isDeepStrictEqual(local.committed, [path])) return;
  const ours = regularBlob(git, head, path);
  const theirs = regularBlob(git, main, path);
  if (!ours || !theirs || ours === theirs) return;
  const outcome = syncMerge(git, head, main);
  if (outcome.kind !== "conflict" || !isDeepStrictEqual(outcome.paths, [path])) return;
  const incoming = conflictText(git, theirs);
  const original = conflictText(git, ours);
  if (incoming !== undefined && original !== undefined) return { base: base.value, ours, theirs, ref: local.ref, incoming, original };
}

type Conflict = NonNullable<ReturnType<typeof inspectConflict>>;

function parentsFor(git: Git, request: DocsConflict, conflict: Conflict) {
  const { head, main, target, path } = request;
  if (target.docs === "branch") return [head, main] as const;
  if (target.docs !== "main") return;
  const snapshot = buildSnapshot(git, { main, spec: target.spec });
  if (!snapshot.ok || snapshot.value.kind !== "built") return;
  const { commit, base, files, deleted } = snapshot.value;
  if (base !== conflict.base || deleted.length || !isDeepStrictEqual(files, [path]) || !validClaimSha(commit)
    || changes(git, base, commit) !== path + "\0" || regularBlob(git, commit, path) !== conflict.ours) return;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", commit]);
  if (parent.ok && parent.value === base) return [main, commit] as const;
}

export function resolvedCommit(git: Git, request: DocsConflict, conflict: Conflict) {
  const { path, text, head, main, target } = request;
  const parents = parentsFor(git, request, conflict);
  if (!parents) return;
  const [first, second] = parents;
  const blob = git.out(["hash-object", "-w", "--stdin"], { stdin: text });
  if (!blob.ok || !validClaimSha(blob.value)) return;
  const body = git.run(["--no-replace-objects", "cat-file", "blob", blob.value]);
  if (body.code || body.stderr || body.stdout !== text) return;
  const message = "docs(spec): resolve " + path + " locally\n\n" + JSON.stringify({ target, head, main, path });
  const draft = commitOnto(git, first, "100644 blob " + blob.value + "\t" + path + "\0", message);
  if (!draft.ok || !validClaimSha(draft.value)) return;
  const tree = git.out(["--no-replace-objects", "rev-parse", "--verify", draft.value + "^{tree}"]);
  if (!tree.ok || !validClaimSha(tree.value)) return;
  const next = git.out(["--no-replace-objects", "commit-tree", tree.value, "-p", first, "-p", second, "-m", message]);
  if (!next.ok || !validClaimSha(next.value)) return;
  const check = git.out(["--no-replace-objects", "show", "-s", "--format=%T %P", next.value]);
  const diff = changes(git, first, next.value);
  if (check.ok && check.value === [tree.value, first, second].join(" ") && (diff === "" || diff === path + "\0")
    && regularBlob(git, next.value, path) === blob.value) return next.value;
}

export function resolutionQuestion(request: DocsConflict, conflict: Conflict, binding: string, refs: string[]) {
  const { target, head, main, path, text } = request;
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([binding, request, conflict, refs]), "hex");
  return [
    "Save a local resolution for " + JSON.stringify(path) + " (" + target.docs + " docs)?",
    "Local " + head + " on " + JSON.stringify(target.branch) + ", published branch " + target.head + ", default " + main + ".",
    "Incoming text " + JSON.stringify(conflict.incoming),
    "Current local text " + JSON.stringify(conflict.original),
    "Proposed text " + JSON.stringify(text),
    "Reply “Yes, resolve locally” to save a separate commit. Checkout, publication and claim stay unchanged.",
    "Resolution check " + key,
  ].join("\n\n");
}
