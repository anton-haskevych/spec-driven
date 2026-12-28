import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { waitForDestination } from "./destination-turn";
import { openSave, releaseSnapshotTurn, type Save } from "./save-attempt";
import { changedPaths, checkOnlyDocs, commitAt, requireValue } from "./save-scope";
import { reconcile, send } from "./save-send";
import type { PushGate } from "./push";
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
  | { kind: "nothing"; main: string };

// `diverged`: main changed the same lines, in these files. Whoever wrote them has to merge main.
export type NotPublished = { ok: false; reason: string; diverged?: string[]; unconfirmed?: true };
export type Publication = { ok: true; value: Published } | NotPublished;

export const divergedIn = (paths: readonly string[]): string => `diverged on main in ${paths.join(", ")}`;

export function publishDocs(git: Git, request: PublishRequest, gate: PushGate = () => undefined): Publication {
  let save: Save | undefined;
  try {
    const source = request.source ?? commitAt(git);
    save = openSave(git, request.defaultBranch, "lane-docs", gate, request.spec);
    reconcile(save);
    if (!save.state.accepted) {
      save.check(source);
      save.state.source = source;
    }
    const result = save.state.accepted ? { ok: true as const, value: save.state.snapshot! } : publishSnapshot(save);
    releaseSnapshotTurn(save);
    if (!result.ok) {
      save.finish();
      return result;
    }
    if (result.value.kind === "nothing") {
      save.finish();
      return { ok: true, value: result.value };
    }
    const value = result.value;
    let snapshotMerged: Result<void>;
    try {
      save.check(save.state.source);
      snapshotMerged = mergeSnapshotBack(git, value.snapshot);
      if (snapshotMerged.ok) save.finish();
    } catch (error) {
      snapshotMerged = { ok: false, reason: error instanceof Error ? error.message : "snapshot merge unavailable" };
    }
    return { ok: true, value: { ...value, snapshotMerged } };
  } catch (error) {
    if (save && !save.state.pending && !save.state.accepted) {
      try { save.finish(); } catch { return { ok: false, reason: "Publication evidence changed. Preserve the original save." }; }
    }
    return { ok: false, reason: error instanceof Error ? error.message : "publication unavailable", ...(save?.state.pending && { unconfirmed: true }) };
  } finally { save?.close(); }
}

export function publishSnapshot(save: Save): { ok: true; value: Prepared } | NotPublished {
  const { git, state, scope: { main, spec } } = save;
  save.turn ??= waitForDestination(git, main);
  save.check(state.source);
  for (let attempt = 0; attempt < 2; attempt++) {
    const tip = requireValue(pinDefault(git, main));
    const prepared = preparePublication(git, { defaultBranch: main, spec, source: state.source }, tip);
    if (!prepared.ok || prepared.value.kind === "nothing") return prepared;
    const value = prepared.value;
    checkOnlyDocs([...value.files, ...value.deleted]);
    const paths = changedPaths(git, tip, value.sha);
    state.snapshot = value;
    const outcome = send(save, { step: "snapshot", branch: main, expected: tip, commit: value.sha, paths }, state.source);
    if (outcome === "accepted") return prepared;
  }
  return { ok: false, reason: "main moved twice while publishing. Branch preserved." };
}

export function mergeSnapshotBack(git: Git, snapshot: string): Result<void> {
  const merged = git.out(["merge", "-q", "--no-edit", snapshot]);
  return merged.ok ? { ok: true, value: undefined } : { ok: false, reason: `${merged.reason}; run git merge --no-edit ${snapshot}` };
}

type Prepared = Exclude<Published, { kind: "published" }> | Omit<Extract<Published, { kind: "published" }>, "snapshotMerged">;

function preparePublication(git: Git, request: PublishRequest, main: string): { ok: true; value: Prepared } | NotPublished {
  const snapshot = buildSnapshot(git, { main, source: request.source, ...(request.spec ? { spec: request.spec } : {}) });
  if (!snapshot.ok) return snapshot;
  if (snapshot.value.kind === "nothing") return { ok: true, value: { kind: "nothing", main } };

  const { commit, files, deleted } = snapshot.value;
  const tree = mergeTree(git, main, commit);
  if (tree.kind === "conflict") return { ok: false, reason: `${divergedIn(tree.paths)}; docs not on main — ${RESOLVE_DOCS_STEP}`, diverged: tree.paths };
  if (tree.kind === "failed") return { ok: false, reason: tree.reason };
  const label = request.spec ? ` ${request.spec}` : "";
  const merged = git.out(["commit-tree", tree.tree, "-p", main, "-p", commit, "-m", `docs(spec): publish${label}`]);
  if (!merged.ok) return merged;

  return { ok: true, value: { kind: "published", sha: merged.value, main, snapshot: commit, files, deleted } };
}
