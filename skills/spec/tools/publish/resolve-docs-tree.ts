import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitCommonDir, gitFailureReason, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { commitsNotOn, ON_A_REMOTE } from "../workspaces/changes";
import { noteKept } from "../workspaces/kept-folders";
import type { Stays } from "../workspaces/stays";
import { removeFolder, whyFolderStays } from "../workspaces/why-folder-stays";
import { isUnfinished } from "./publications";
import type { CapturedDocs } from "./scoped-docs";
import { parseWorktreeList, RESOLVE_DOCS_BRANCH_PREFIX } from "../workspaces/list";

export interface Round {
  capture?: CapturedDocs;
  source: string;
  owner: string;
  branch: string;
  tip: string;
  docs: string;
  round: number;
  // Its documents are on main, and the tree is only still there.
  isLanded?: true;
}

// `clone`: the folder whose Git `git` is.
export interface Clone { git: Git; clone: string; runner: Runner }

// In the tree's own git dir, so `git worktree remove` deletes it with the tree and the two never drift.
const ROUND_FILE = "spec-driven-resolve.json";
const STALE_MS = 24 * 60 * 60 * 1000;

export function readRound(tree: Git): Round | undefined {
  const file = roundFile(tree);
  if (!file || !existsSync(file)) return undefined;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRound(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeRound(tree: Git, round: Round): void {
  const file = roundFile(tree);
  if (file) writeFileSync(file, JSON.stringify(round));
}

// Undefined: it is gone, or there was none. Otherwise why it stays, by the same rule as every other folder.
export function removeTree({ git, clone, runner }: Clone, { dir, branch }: { dir: string; branch: string }): Stays | undefined {
  if (existsSync(dir)) {
    const stays = whyFolderStays(clone, dir, runner);
    if (stays) return stays;
  }
  const removed = removeFolder(clone, dir, runner);
  if (existsSync(dir)) return { why: "unread", names: [gitFailureReason(removed.stderr) || `exit ${removed.code}`] };
  git.run(["branch", "-q", "-D", branch]);
}

// A session that died or was resumed under a new id leaves its tree behind; a round takes minutes, not a day. What it
// resolved is nowhere else, so only one without any goes.
export function reapStaleTrees(at: Clone, gitIn: (dir: string) => Git, own: string, now: Date): void {
  const { git } = at, listed = git.run(["worktree", "list", "--porcelain"]), common = gitCommonDir(git);
  if (listed.code !== 0 || !common.ok) return;
  const looked = staleTrees(parseWorktreeList(listed.stdout), own, (dir) => roundAge(gitIn(dir), now)).flatMap(({ path, branch }) => {
    const round = readRound(gitIn(path));
    if (!round?.branch || isUnfinished({ commonDir: common.value, branch: round.branch })) return [];
    const stays = unpublished(gitIn(path)) ?? removeTree(at, { dir: path, branch });
    return [{ path, branch, ...(stays && { stays }) }];
  });
  if (looked.length) noteKept(git, looked, { now: now.getTime() });
}

function unpublished(tree: Git): Stays | undefined {
  const own = commitsNotOn(tree, ON_A_REMOTE);
  if (!own.ok) return { why: "unread", names: [own.reason] };
  return own.value ? { why: "only-copies", names: ["a commit that no remote has"] } : undefined;
}

// One without a round may be somebody's who is making it right now.
export function staleTrees(trees: readonly { path: string; branch?: string }[], own: string, ageOf: (dir: string) => number | undefined): { path: string; branch: string }[] {
  return trees.flatMap(({ path, branch }) =>
    path !== own && branch?.startsWith(RESOLVE_DOCS_BRANCH_PREFIX) && (ageOf(path) ?? 0) > STALE_MS ? [{ path, branch }] : []);
}

function roundAge(tree: Git, now: Date): number | undefined {
  const file = roundFile(tree);
  return file && existsSync(file) ? now.getTime() - statSync(file).mtimeMs : undefined;
}

function roundFile(tree: Git): string | undefined {
  const gitDir = tree.out(["rev-parse", "--absolute-git-dir"]);
  return gitDir.ok ? join(gitDir.value, ROUND_FILE) : undefined;
}

function isRound(value: unknown): value is Round {
  if (typeof value !== "object" || value === null) return false;
  const { tip, docs, round } = value as Record<string, unknown>;
  return typeof tip === "string" && typeof docs === "string" && typeof round === "number";
}
