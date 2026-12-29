import { uncommitted } from "../workspaces/changes";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "../core/git";
import { conflictedPaths } from "../core/git-status";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { RESOLVE_DOCS_BRANCH_PREFIX } from "../workspaces/list";
import { staysBecause } from "../workspaces/stays";
import { pathsOutsideSpecDocs, type PushGate } from "./push";
import { readRound, reapStaleTrees, removeTree, writeRound, type Round } from "./resolve-docs-tree";
import { isUnfinished } from "./publications";
import { resolveDocsCommand } from "./render";
import { openSave, releaseSnapshotTurn, type Save } from "./save-attempt";
import { changedPaths, checkScope, commitAt, publicationScope } from "./save-scope";
import { containsCommit, reconcile, send } from "./save-send";
import { pinDefault } from "./snapshot";
import { captureDocs } from "./scoped-docs";
import { proposalFromTree, sides } from "./doc-proposal";
import { wakeDocuments } from "../sync/start-documents";
import { projectHere } from "../workspaces/clone-hub";
import { heldConflict } from "./doc-queue";
import { conflictFor, rememberConflict } from "./named-save";

export const MAX_ROUNDS = 3;

// Feature branch or main checkout: the command picks the side, so the flow never asks which.
export interface DocsSide {
  pick(tip: string, source: string): Result<string>;
  catchUp(save: Save, main: string, docs: string): CaughtUp;
}

export interface CaughtUp {
  checkout: string;
  lines: string[];
}

export interface ResolveSetup {
  spec?: string;
  // The checkout that asks, its Git and the runner of both.
  clone: string;
  runner: Runner;
  git: Git;
  gitIn(dir: string): Git;
  defaultBranch: string;
  treesRoot: string;
  session: string;
  side: DocsSide;
  gate: PushGate;
  now: Date;
}

export type Resolution =
  | { kind: "conflict"; tree: string; paths: string[]; round: number }
  | { kind: "unfinished"; tree: string; reason: string }
  | { kind: "pushed"; sha: string; caughtUp: Result<CaughtUp> }
  | { kind: "stuck"; tree: string; paths: string[] }
  | { kind: "refused"; reason: string };

interface Tree {
  resume: string;
  dir: string;
  branch: string;
  git: Git;
}

// Origin's tip is the tree's first parent. A tree already there is never wiped, so a resolution and its round
// count survive a second start.
const reason = (error: unknown) => error instanceof Error ? error.message : "cannot verify resolution";

export function resolveDocs(setup: ResolveSetup): Resolution {
  try { return startResolution(setup); }
  catch (error) { return { kind: "refused", reason: reason(error) }; }
}

function startResolution(setup: ResolveSetup): Resolution {
  const tree = treeOf(setup);
  const scope = publicationScope(setup.git, setup.defaultBranch, "resolve-docs", setup.spec);
  if (isUnfinished({ commonDir: scope.common, branch: scope.branch })) return pushResolution(setup);
  reapStaleTrees(setup, setup.gitIn, tree.dir, setup.now);
  const found = existsSync(tree.dir) ? readRound(tree.git) : undefined;
  const stays = found?.isLanded && removeTree(setup, tree);
  if (stays) return { kind: "refused", reason: `the tree of an earlier resolution is still there, ${tree.dir}: ${staysBecause(stays)}` };
  const standing = found?.isLanded ? undefined : found;
  if (standing && standing.owner !== scope.key) throw Error("resolution owner changed");
  if (standing) return whereItStands(tree, standing);

  const capture = setup.spec && scope.branch === scope.main
    ? conflictFor(scope.key) ?? heldConflict(scope) ?? captureDocs(setup.clone, setup.runner, scope.main, setup.spec, []) : undefined;
  if (capture) {
    checkScope(setup.git, capture.scope);
    if (!capture.paths.length) throw Error("no committed changes to resolve");
    rememberConflict(scope.key, capture);
  }
  const tip = pinDefault(setup.git, setup.defaultBranch, NETWORK);
  if (!tip.ok) return { kind: "refused", reason: `can't reach origin (${tip.reason})` };
  if (existsSync(tree.dir)) throw Error("cannot verify existing resolution tree");
  const source = capture?.source ?? commitAt(setup.git);
  const isolated = capture && sides(setup.gitIn(scope.top), capture, tip.value);
  const docs = isolated ? { ok: true as const, value: isolated.docs } : setup.side.pick(tip.value, source);
  checkScope(setup.git, scope, capture ? undefined : source);
  if (!docs.ok) return { kind: "refused", reason: docs.reason };

  removeTree(setup, tree);
  const added = setup.git.out(["worktree", "add", "-q", "-B", tree.branch, tree.dir, isolated?.remote ?? tip.value]);
  if (!added.ok) return { kind: "refused", reason: added.reason };
  const round: Round = { source, owner: scope.key, branch: scope.branch, tip: tip.value, docs: docs.value, round: 1, capture };
  writeRound(tree.git, round);
  const merged = mergeDocs(tree, round, docs.value);
  // Nobody resolved anything in it yet.
  if (merged !== "clean" && merged.kind === "refused") removeTree(setup, tree);
  return merged === "clean" ? pushResolution(setup) : merged;
}

export function pushResolution(setup: ResolveSetup): Resolution {
  const tree = treeOf(setup);
  const round = existsSync(tree.dir) ? readRound(tree.git) : undefined;
  if (!round) return { kind: "refused", reason: "cannot verify the original resolve-docs tree for this session" };
  let save: Save | undefined;
  try {
    const capture = conflictFor(round.owner);
    if (JSON.stringify(capture) !== JSON.stringify(round.capture)) throw Error("resolution scope changed");
    save = openSave(setup.git, setup.defaultBranch, "resolve-docs", setup.gate, setup.spec, { capture });
    if (save.scope.key !== round.owner || save.state.source !== round.source) throw Error("resolution owner or source changed");
    reconcile(save);
    const head = commitAt(tree.git);
    if (save.state.resolution && save.state.resolution !== head) throw Error("resolution commit changed");
    const unfinished = notCommitted(tree, round.tip);
    if (unfinished) throw Error(unfinished);
    if (!save.state.accepted) {
      const stopped = landResolution(setup, save, tree, round, head);
      if (stopped) return stopped;
    }
    releaseSnapshotTurn(save);
    const caught: CaughtUp = capture ? { checkout: "", lines: [] } : setup.side.catchUp(save, head, round.docs);
    caught.lines.push(...save.state.warnings);
    save.check();
    if (commitAt(tree.git) !== head || notCommitted(tree, round.tip)) throw Error("resolution tree changed");
    save.finish();
    if (capture) rememberConflict(round.owner);
    const project = capture?.requestId && projectHere(setup.git);
    if (project) wakeDocuments(project.project);
    const stays = removeTree(setup, tree);
    if (stays) writeRound(tree.git, { ...round, isLanded: true });
    // The shell that pushes can still be in it. The next resolution or the next day takes it then.
    if (stays && stays.why !== "in-use") caught.lines.push(`${tree.dir} stays: ${staysBecause(stays)}`);
    return { kind: "pushed", sha: save.state.receipt?.landed ?? head, caughtUp: { ok: true, value: caught } };
  } catch (error) {
    const state = save?.state;
    if (state?.accepted && state.resolution)
      return { kind: "pushed", sha: state.receipt?.landed ?? state.resolution, caughtUp: { ok: false, reason: [reason(error), ...state.warnings].join("\n") } };
    if (save && !state?.pending) {
      try { save.finish(); } catch { return { kind: "unfinished", tree: tree.dir, reason: "resolution ownership changed" }; }
    }
    return { kind: "unfinished", tree: tree.dir, reason: reason(error) };
  } finally {
    save?.close();
  }
}

function landResolution(setup: ResolveSetup, save: Save, tree: Tree, round: Round, head: string): Resolution | undefined {
  const paths = changedPaths(tree.git, round.tip, head);
  const { capture } = round;
  const outside = capture ? paths.filter(path => !capture.paths.includes(path)) : pathsOutsideSpecDocs(paths);
  if (outside.length > 0) {
    save.finish();
    return { kind: "refused", reason: `the resolution changes ${outside.join(", ")}, outside ${capture ? "the selected documents" : "spec docs"} — nothing pushed; take that out in ${tree.dir}, commit, then ${tree.resume}` };
  }
  if (!containsCommit(tree.git, head, round.tip) || !containsCommit(tree.git, head, round.docs))
    throw Error("resolution lost the original tip or document history");
  save.state.resolution = head;
  const commit = capture ? proposalFromTree(tree.git, capture, round.tip, head + "^{tree}") : head;
  const source = capture ? undefined : round.source;
  const result = send(save, { step: "resolution", branch: setup.defaultBranch, expected: round.tip, commit, paths, documents: capture }, source);
  if (result === "race") {
    save.check(source);
    if (commitAt(tree.git) !== head) throw Error("resolution changed");
    save.finish();
    return nextRound(setup, tree, round, head, paths);
  }
}

function treeOf(setup: ResolveSetup): Tree {
  const dir = join(setup.treesRoot, `.resolve-docs-${setup.session}`);
  return { dir, branch: `${RESOLVE_DOCS_BRANCH_PREFIX}${setup.session}`, git: setup.gitIn(dir), resume: resolveDocsCommand(setup.spec) + " --push" };
}

function mergeDocs(tree: Tree, round: Round, commit: string): Resolution | "clean" {
  const merged = tree.git.run(["merge", "-q", "--no-edit", commit]);
  if (merged.code === 0) return "clean";
  const paths = conflictedPaths(tree.git);
  if (paths.length > 0) return { kind: "conflict", tree: tree.dir, paths: paths.map((path) => join(tree.dir, path)), round: round.round };
  return { kind: "refused", reason: `git merge failed in the tree: ${merged.stderr.trim() || `exit ${merged.code}`}` };
}

// Origin moved during the resolution: its new tip becomes the first parent again and the resolution is merged onto
// it, so nothing resolved is lost. A clean re-merge is reported, not pushed: no retry loop inside --push.
function nextRound(setup: ResolveSetup, tree: Tree, round: Round, resolution: string, changed: string[]): Resolution {
  if (round.round >= MAX_ROUNDS) return { kind: "stuck", tree: tree.dir, paths: changed };
  const tip = pinDefault(setup.git, setup.defaultBranch, NETWORK);
  if (!tip.ok) return { kind: "unfinished", tree: tree.dir, reason: `can't reach origin (${tip.reason}); run ${tree.resume} again` };
  const reset = tree.git.out(["reset", "-q", "--hard", tip.value]);
  if (!reset.ok) return { kind: "unfinished", tree: tree.dir, reason: reset.reason };
  const next: Round = { ...round, tip: tip.value, round: round.round + 1 };
  writeRound(tree.git, next);
  const merged = mergeDocs(tree, next, resolution);
  if (merged !== "clean" && merged.kind === "refused") {
    // The tree goes back to the resolution, which is nowhere else.
    tree.git.run(["reset", "-q", "--hard", resolution]);
    writeRound(tree.git, round);
    return { kind: "unfinished", tree: tree.dir, reason: `${merged.reason}. Your resolution is still in ${tree.dir}` };
  }
  return merged === "clean" ? { kind: "conflict", tree: tree.dir, paths: [], round: next.round } : merged;
}

function whereItStands(tree: Tree, round: Round): Resolution {
  const inMerge = tree.git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0;
  const paths = inMerge ? conflictedPaths(tree.git).map((path) => join(tree.dir, path)) : [];
  return { kind: "conflict", tree: tree.dir, paths, round: round.round };
}

function notCommitted(tree: Tree, tip: string): string | undefined {
  const commit = `git -C ${tree.dir} commit -a --no-edit`;
  if (tree.git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0) return `the merge in ${tree.dir} isn't committed — resolve, then ${commit}, then ${tree.resume}`;
  const edits = uncommitted(tree.git);
  if (!edits.ok) return edits.reason;
  if (edits.value.paths.length) return `uncommitted edits in ${tree.dir} — ${commit}, then ${tree.resume}`;
  const markers = markerFiles(tree.git, tip);
  if (markers.length > 0) return `conflict markers left in ${markers.map((path) => join(tree.dir, path)).join(", ")} — fix them, commit, then ${tree.resume}`;
  return undefined;
}

// `git diff --check` also flags whitespace; only leftover conflict markers block the push.
function markerFiles(git: Git, tip: string): string[] {
  const checked = git.run(["diff", "--check", tip, "HEAD"]);
  if (checked.code !== 0 && checked.code !== 2) throw Error("cannot verify conflict markers");
  const lines = checked.stdout.split("\n").filter((line) => line.includes("leftover conflict marker"));
  return [...new Set(lines.map((line) => line.split(":")[0] ?? ""))].filter(Boolean);
}
