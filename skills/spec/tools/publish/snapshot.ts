import { originTip } from "../core/local-commits";
import { validClaimSha } from "../claims/remote-documents";
import { gitFailureReason, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { networkGit } from "../core/remote-git";
import type { AsyncRunner, RunOptions } from "../core/run";
import { isSpecDocPath } from "../core/spec-folders";
import { commitOnto, entriesAt, withoutPaths } from "./commit-onto";

export const SNAPSHOT_SUBJECT = "docs(spec): snapshot";

export interface SpecDocChanges {
  publish: string[];
  deleted: string[];
}

export type Snapshot =
  | { kind: "built"; commit: string; base: string; files: string[]; deleted: string[] }
  | { kind: "nothing" };

export interface SnapshotRequest {
  source?: string;
  main: string;
  spec?: string;
}

// `absent`: origin answered, and it has no such branch.
export type Pin = Result<string> & { absent?: true };

export function pinDefault(git: Git, branch: string, options: Omit<RunOptions, "cwd"> = NETWORK): Pin {
  const steps = pinSteps(git, branch), network = networkGit(git);
  let step = steps.next();
  while (!step.done) step = steps.next(network.out(step.value, options));
  return step.value;
}

// The same without keeping other work of this process waiting.
export async function pinBranch(git: Git, branch: string, runner: AsyncRunner, options: RunOptions): Promise<Pin> {
  const steps = pinSteps(git, branch);
  let step = steps.next();
  while (!step.done) {
    const { code, stdout, stderr } = await runner.run(["git", ...step.value], options);
    step = steps.next(code === 0 ? { ok: true, value: stdout.trim() } : { ok: false, reason: `git ${step.value[0]} failed: ${gitFailureReason(stderr) || `exit ${code}`}` });
  }
  return step.value;
}

// Share the exact advertised-commit and direct-ref checks across both runners.
function* pinSteps(git: Git, branch: string): Generator<string[], Pin, Result<string>> {
  const source = "refs/heads/" + branch;
  const tracking = "refs/remotes/origin/" + branch;
  if (!git.out(["check-ref-format", source]).ok) return { ok: false, reason: "invalid branch to fetch" };
  const isDirect = () => git.run(["symbolic-ref", "-q", "--no-recurse", tracking]).code === 1;
  const unsafe = { ok: false, reason: "cannot verify a direct tracking ref for origin/" + branch } as const;
  if (!isDirect()) return unsafe;
  const previous = originTip(git, branch);
  const fetched = yield* fetchAdvertisedCommit(source);
  if (!fetched.ok) return fetched;
  if (!isDirect()) return unsafe;
  // A fetch destination could become symbolic during the network call and redirect the write into a local branch.
  const updated = git.out(["update-ref", "--no-deref", tracking, fetched.value, previous.ok ? previous.value : ""]);
  const pinned = originTip(git, branch);
  // Another command can pin the same commit first. Git refuses the second one, and the ref is right.
  if (!updated.ok && !(isDirect() && pinned.ok && pinned.value === fetched.value)) return updated;
  return pinned.ok && pinned.value === fetched.value ? pinned : unsafe;
}

function* fetchAdvertisedCommit(source: string): Generator<string[], Pin, Result<string>> {
  const listed = yield ["ls-remote", "--refs", "origin", source];
  if (!listed.ok) return { ok: false, reason: "git fetch failed: " + listed.reason };
  if (!listed.value) return { ok: false, reason: "origin has no branch " + source.slice("refs/heads/".length), absent: true };
  const [tip] = listed.value.split("\t");
  if (!tip || !validClaimSha(tip) || listed.value !== tip + "\t" + source)
    return { ok: false, reason: "cannot verify " + source + " on origin" };
  const fetched = yield ["fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune",
    "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin", tip];
  return fetched.ok ? { ok: true, value: tip } : fetched;
}

export function specDocChanges(nameStatusZ: string): SpecDocChanges {
  const fields = nameStatusZ.split("\0");
  const changes: SpecDocChanges = { publish: [], deleted: [] };
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [status, path] = [fields[index], fields[index + 1] ?? ""];
    if (!isSpecDocPath(path)) continue;
    if (status === "A" || status === "M") changes.publish.push(path);
    if (status === "D") changes.deleted.push(path);
  }
  return changes;
}

export interface PendingSpecDocs extends SpecDocChanges {
  base: string;
}

// The one definition of "this branch's spec docs not on main": committed since the snapshot base, and not
// already holding main's content (after a squash merge main has them all).
export function pendingSpecDocs(git: Git, main: string, source = "HEAD"): Result<PendingSpecDocs> {
  const base = snapshotBase(git, main, source);
  if (!base.ok) return base;
  const diff = git.run(["diff", "--name-status", "--no-renames", "-z", base.value, source]);
  if (diff.code !== 0) return { ok: false, reason: `git diff failed: ${gitFailureReason(diff.stderr)}` };
  const { publish, deleted } = specDocChanges(diff.stdout);
  const differing = differFromMain(git, main, [...publish, ...deleted], source);
  if (!differing.ok) return differing;
  const stillThere = (path: string) => differing.value.has(path);
  return { ok: true, value: { base: base.value, publish: publish.filter(stillThere), deleted: deleted.filter(stillThere) } };
}

export function buildSnapshot(git: Git, request: SnapshotRequest): Result<Snapshot> {
  const pending = pendingSpecDocs(git, request.main, request.source);
  if (!pending.ok) return pending;
  const { base, publish, deleted } = pending.value;
  if (publish.length + deleted.length === 0) return { ok: true, value: { kind: "nothing" } };
  const commit = snapshotCommit(git, base, pending.value, request.spec, request.source);
  return commit.ok ? { ok: true, value: { kind: "built", commit: commit.value, base, files: publish, deleted } } : commit;
}

function differFromMain(git: Git, main: string, paths: readonly string[], source: string): Result<Set<string>> {
  if (paths.length === 0) return { ok: true, value: new Set() };
  const diff = git.run(["--literal-pathspecs", "diff", "--name-only", "--no-renames", "-z", main, source, "--", ...paths]);
  if (diff.code !== 0) return { ok: false, reason: `git diff failed: ${gitFailureReason(diff.stderr)}` };
  return { ok: true, value: new Set(diff.stdout.split("\0").filter(Boolean)) };
}

function snapshotBase(git: Git, main: string, source: string): Result<string> {
  const mergeBase = git.out(["merge-base", source, main]);
  if (!mergeBase.ok) return mergeBase;
  const last = git.out(["log", "-1", "--format=%H", `--grep=^${SNAPSHOT_SUBJECT}`, source]);
  if (!last.ok || !last.value) return mergeBase;
  const alreadyOnMain = git.run(["merge-base", "--is-ancestor", last.value, mergeBase.value]).code === 0;
  return alreadyOnMain ? mergeBase : last;
}

function snapshotCommit(git: Git, base: string, { publish, deleted }: SpecDocChanges, spec: string | undefined, source = "HEAD"): Result<string> {
  const entries = entriesAt(git, source, publish);
  if (!entries.ok) return entries;
  return commitOnto(git, base, entries.value + withoutPaths(deleted), spec ? `${SNAPSHOT_SUBJECT} ${spec}` : SNAPSHOT_SUBJECT);
}
