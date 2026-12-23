import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitCommonDir, type Git } from "../core/git";
import { isUnfinished } from "./publications";
import { parseWorktreeList, RESOLVE_DOCS_BRANCH_PREFIX } from "../workspaces/list";

export interface Round {
  source: string;
  owner: string;
  branch: string;
  tip: string;
  docs: string;
  round: number;
}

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

// Each step may find nothing to remove; a stale registration is pruned so the branch can go.
export function removeTree(git: Git, dir: string, branch: string): void {
  git.run(["worktree", "remove", "--force", dir]);
  git.run(["worktree", "prune"]);
  git.run(["branch", "-q", "-D", branch]);
}

// A session that died or was resumed under a new id leaves its tree behind; a round takes minutes, not a day.
export function reapStaleTrees(git: Git, gitIn: (dir: string) => Git, own: string, now: Date): void {
  const listed = git.run(["worktree", "list", "--porcelain"]);
  if (listed.code !== 0) return;
  for (const tree of staleTrees(parseWorktreeList(listed.stdout), own, (dir) => roundAge(gitIn(dir), now))) {
    const round = readRound(gitIn(tree.path));
    const common = gitCommonDir(git);
    if (!common.ok || (round && (!round.branch || isUnfinished({ commonDir: common.value, branch: round.branch })))) continue;
    removeTree(git, tree.path, tree.branch);
  }
}

export function staleTrees(trees: readonly { path: string; branch?: string }[], own: string, ageOf: (dir: string) => number | undefined): { path: string; branch: string }[] {
  return trees.flatMap(({ path, branch }) => {
    if (path === own || !branch?.startsWith(RESOLVE_DOCS_BRANCH_PREFIX)) return [];
    const age = ageOf(path);
    return age === undefined || age > STALE_MS ? [{ path, branch }] : [];
  });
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
