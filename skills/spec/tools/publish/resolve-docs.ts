import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "../core/git";
import { conflictedPaths } from "../core/git-status";
import { leasePush, NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { RESOLVE_DOCS_BRANCH_PREFIX } from "../workspaces/list";
import { pathsOutsideSpecDocs } from "./push";
import { readRound, reapStaleTrees, removeTree, writeRound, type Round } from "./resolve-docs-tree";
import { pinDefault } from "./snapshot";

export const MAX_ROUNDS = 3;

// Feature branch or main checkout: the command picks the side, so the flow never asks which.
export interface DocsSide {
  pick(tip: string): Result<string>;
  catchUp(main: string, docs: string): Result<CaughtUp>;
}

export interface CaughtUp {
  checkout: string;
  lines: string[];
}

export interface ResolveSetup {
  git: Git;
  gitIn(dir: string): Git;
  defaultBranch: string;
  treesRoot: string;
  session: string;
  side: DocsSide;
  now: Date;
}

export type Resolution =
  | { kind: "conflict"; tree: string; paths: string[]; round: number }
  | { kind: "unfinished"; tree: string; reason: string }
  | { kind: "pushed"; sha: string; caughtUp: Result<CaughtUp> }
  | { kind: "stuck"; paths: string[] }
  | { kind: "refused"; reason: string };

interface Tree {
  dir: string;
  branch: string;
  git: Git;
}

// Origin's tip is the tree's first parent. A tree already there is never wiped, so a resolution and its round
// count survive a second start.
export function resolveDocs(setup: ResolveSetup): Resolution {
  const tree = treeOf(setup);
  reapStaleTrees(setup.git, setup.gitIn, tree.dir, setup.now);
  const standing = existsSync(tree.dir) ? readRound(tree.git) : undefined;
  if (standing) return whereItStands(tree, standing);

  const tip = pinDefault(setup.git, setup.defaultBranch, NETWORK);
  if (!tip.ok) return { kind: "refused", reason: `can't reach origin (${tip.reason})` };
  const docs = setup.side.pick(tip.value);
  if (!docs.ok) return { kind: "refused", reason: docs.reason };

  removeTree(setup.git, tree.dir, tree.branch);
  const added = setup.git.out(["worktree", "add", "-q", "-B", tree.branch, tree.dir, tip.value]);
  if (!added.ok) return { kind: "refused", reason: added.reason };
  const round: Round = { tip: tip.value, docs: docs.value, round: 1 };
  writeRound(tree.git, round);
  const merged = mergeDocs(setup, tree, round, docs.value);
  return merged === "clean" ? pushResolution(setup) : merged;
}

export function pushResolution(setup: ResolveSetup): Resolution {
  const tree = treeOf(setup);
  const round = existsSync(tree.dir) ? readRound(tree.git) : undefined;
  if (!round) return { kind: "refused", reason: "no resolve-docs tree for this session — run spec.ts resolve-docs first" };
  const unfinished = notCommitted(tree, round.tip);
  if (unfinished) return { kind: "unfinished", tree: tree.dir, reason: unfinished };

  const changed = changedFiles(tree.git, round.tip);
  const outside = pathsOutsideSpecDocs(changed);
  if (outside.length > 0) return giveUp(setup, tree, `the resolution changes ${outside.join(", ")}, outside spec docs — nothing pushed; the tree is removed`);

  const head = tree.git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return { kind: "refused", reason: head.reason };
  const ref = `refs/heads/${setup.defaultBranch}`;
  const landed = leasePush(tree.git, ref, round.tip, `HEAD:${ref}`);
  if (landed.kind === "offline") return { kind: "unfinished", tree: tree.dir, reason: `can't reach origin (${landed.reason}); run spec.ts resolve-docs --push again` };
  if (landed.kind === "refused") return nextRound(setup, tree, round, head.value, changed);

  removeTree(setup.git, tree.dir, tree.branch);
  return { kind: "pushed", sha: head.value, caughtUp: setup.side.catchUp(head.value, round.docs) };
}

function treeOf(setup: ResolveSetup): Tree {
  const dir = join(setup.treesRoot, `.resolve-docs-${setup.session}`);
  return { dir, branch: `${RESOLVE_DOCS_BRANCH_PREFIX}${setup.session}`, git: setup.gitIn(dir) };
}

function mergeDocs(setup: ResolveSetup, tree: Tree, round: Round, commit: string): Resolution | "clean" {
  const merged = tree.git.run(["merge", "-q", "--no-edit", commit]);
  if (merged.code === 0) return "clean";
  const paths = conflictedPaths(tree.git);
  if (paths.length > 0) return { kind: "conflict", tree: tree.dir, paths: paths.map((path) => join(tree.dir, path)), round: round.round };
  return giveUp(setup, tree, `git merge failed in the tree: ${merged.stderr.trim() || `exit ${merged.code}`}`);
}

// Origin moved during the resolution: its new tip becomes the first parent again and the resolution is merged onto
// it, so nothing resolved is lost. A clean re-merge is reported, not pushed: no retry loop inside --push.
function nextRound(setup: ResolveSetup, tree: Tree, round: Round, resolution: string, changed: string[]): Resolution {
  if (round.round >= MAX_ROUNDS) {
    removeTree(setup.git, tree.dir, tree.branch);
    return { kind: "stuck", paths: changed };
  }
  const tip = pinDefault(setup.git, setup.defaultBranch, NETWORK);
  if (!tip.ok) return { kind: "unfinished", tree: tree.dir, reason: `can't reach origin (${tip.reason}); run spec.ts resolve-docs --push again` };
  const reset = tree.git.out(["reset", "-q", "--hard", tip.value]);
  if (!reset.ok) return giveUp(setup, tree, reset.reason);
  const next: Round = { ...round, tip: tip.value, round: round.round + 1 };
  writeRound(tree.git, next);
  const merged = mergeDocs(setup, tree, next, resolution);
  return merged === "clean" ? { kind: "conflict", tree: tree.dir, paths: [], round: next.round } : merged;
}

function whereItStands(tree: Tree, round: Round): Resolution {
  const inMerge = tree.git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0;
  const paths = inMerge ? conflictedPaths(tree.git).map((path) => join(tree.dir, path)) : [];
  return { kind: "conflict", tree: tree.dir, paths, round: round.round };
}

function notCommitted(tree: Tree, tip: string): string | undefined {
  const commit = `git -C ${tree.dir} commit -a --no-edit`;
  if (tree.git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0) return `the merge in ${tree.dir} isn't committed — resolve, then ${commit}, then spec.ts resolve-docs --push`;
  const status = tree.git.out(["status", "--porcelain", "-z", "--untracked-files=no"]);
  if (status.ok && status.value !== "") return `uncommitted edits in ${tree.dir} — ${commit}, then spec.ts resolve-docs --push`;
  const markers = markerFiles(tree.git, tip);
  if (markers.length > 0) return `conflict markers left in ${markers.map((path) => join(tree.dir, path)).join(", ")} — fix them, commit, then spec.ts resolve-docs --push`;
  return undefined;
}

// `git diff --check` also flags whitespace; only leftover conflict markers block the push.
function markerFiles(git: Git, tip: string): string[] {
  const checked = git.run(["diff", "--check", tip, "HEAD"]);
  const lines = checked.stdout.split("\n").filter((line) => line.includes("leftover conflict marker"));
  return [...new Set(lines.map((line) => line.split(":")[0] ?? ""))].filter(Boolean);
}

// A diff against the tip, not a log: git log --name-only lists no files for a merge commit.
function changedFiles(git: Git, tip: string): string[] {
  const listed = git.out(["diff", "--name-only", "-z", tip, "HEAD"]);
  return listed.ok ? listed.value.split("\0").filter(Boolean) : [];
}

function giveUp(setup: ResolveSetup, tree: Tree, reason: string): Resolution {
  removeTree(setup.git, tree.dir, tree.branch);
  return { kind: "refused", reason };
}
