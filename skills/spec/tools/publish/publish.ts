import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { PUSH_WITH_HOOKS } from "../core/remote-push";
import type { Result } from "../core/result";
import { RESOLVE_DOCS_STEP } from "./render";
import { buildSnapshot, pinDefault } from "./snapshot";

export interface PublishRequest {
  source?: string;
  defaultBranch: string;
  spec?: string;
}

export type Published =
  | { kind: "published"; sha: string; main: string; snapshot: string; files: string[]; deleted: string[]; snapshotMerged: Result<void> }
  | { kind: "nothing"; main: string; deleted: string[] };

type Attempt = Result<Published> | { retry: true };

export const NON_FAST_FORWARD = /\[rejected\].*\((non-fast-forward|fetch first)\)/;

export const DIVERGED_TAIL = `; docs not on main — ${RESOLVE_DOCS_STEP}`;

export function divergedOnMain(paths: readonly string[]): string {
  return `diverged on main in ${paths.join(", ")}${DIVERGED_TAIL}`;
}

export function publishDocs(git: Git, request: PublishRequest): Result<Published> {
  const first = publishAttempt(git, request);
  if (!("retry" in first)) return first;
  const second = publishAttempt(git, request);
  if (!("retry" in second)) return second;
  return { ok: false, reason: "main moved twice while publishing; nothing pushed — run publish-docs again" };
}

function publishAttempt(git: Git, request: PublishRequest): Attempt {
  const main = pinDefault(git, request.defaultBranch);
  if (!main.ok) return main;
  const prepared = preparePublication(git, request, main.value);
  if (!prepared.ok) return prepared;
  if (prepared.value.kind === "nothing") return { ok: true, value: prepared.value };
  const { sha, snapshot } = prepared.value;
  const pushed = git.run(["push", "-q", "origin", `${sha}:refs/heads/${request.defaultBranch}`], PUSH_WITH_HOOKS);
  if (pushed.code !== 0 && NON_FAST_FORWARD.test(pushed.stderr)) return { retry: true };
  if (pushed.code !== 0) return { ok: false, reason: `push to ${request.defaultBranch} rejected: ${pushed.stderr.trim()}` };

  const snapshotMerged = mergeSnapshotBack(git, snapshot);
  return { ok: true, value: { ...prepared.value, snapshotMerged } };
}

export function mergeSnapshotBack(git: Git, snapshot: string): Result<void> {
  const merged = git.out(["merge", "-q", "--no-edit", snapshot]);
  return merged.ok ? { ok: true, value: undefined } : { ok: false, reason: `${merged.reason}; run git merge --no-edit ${snapshot}` };
}

type Prepared = Exclude<Published, { kind: "published" }> | Omit<Extract<Published, { kind: "published" }>, "snapshotMerged">;

export function preparePublication(git: Git, request: PublishRequest, main: string): Result<Prepared> {
  const snapshot = buildSnapshot(git, { main, source: request.source, ...(request.spec ? { spec: request.spec } : {}) });
  if (!snapshot.ok) return snapshot;
  if (snapshot.value.kind === "nothing") return { ok: true, value: { kind: "nothing", main, deleted: snapshot.value.deleted } };

  const { commit, files, deleted } = snapshot.value;
  const tree = mergeTree(git, main, commit);
  if (tree.kind === "conflict") return { ok: false, reason: divergedOnMain(tree.paths) };
  if (tree.kind === "failed") return { ok: false, reason: tree.reason };
  const label = request.spec ? ` ${request.spec}` : "";
  const merged = git.out(["commit-tree", tree.tree, "-p", main, "-p", commit, "-m", `docs(spec): publish${label}`]);
  if (!merged.ok) return merged;

  return { ok: true, value: { kind: "published", sha: merged.value, main, snapshot: commit, files, deleted } };
}
