import { existsSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";

export interface Workspace {
  path: string;
  head: string;
  branch?: string;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
  isMain: boolean;
}

const BRANCH_REF_PREFIX = "refs/heads/";

// resolve-docs' throwaway trees: nobody works in them, so no scan, placement, prune or board sees them.
export const RESOLVE_DOCS_BRANCH_PREFIX = "spec-driven/resolve-docs-";

export function loadWorkspaces(git: Git): Result<Workspace[]> {
  const listed = git.run(["--no-optional-locks", "worktree", "list", "--porcelain"]);
  if (listed.code !== 0) return { ok: false, reason: `git worktree list failed: ${listed.stderr.trim() || `exit ${listed.code}`}` };
  const workspaces = parseWorktreeList(listed.stdout).filter((workspace) => !workspace.branch?.startsWith(RESOLVE_DOCS_BRANCH_PREFIX));
  return { ok: true, value: workspaces.map((workspace) => ({ ...workspace, path: canonicalPath(workspace.path) })) };
}

// Session cwds and claims hold resolved paths (macOS: /private/var, not /var); compare like with like.
// Resolve symlinks before "..". Bun's non-native realpathSync collapses it lexically first.
export function canonicalPath(path: string): string {
  return existsSync(path) ? realpathSync.native(path) : path;
}

// `git worktree list --porcelain`: one block of attribute lines per worktree, blank-line separated,
// the main worktree first (git-worktree(1), "Porcelain Format").
export function parseWorktreeList(porcelain: string): Workspace[] {
  const blocks = porcelain.split(/\n\n+/).map((block) => block.split("\n").filter(Boolean));
  return blocks.flatMap((lines, index) => {
    const workspace = parseBlock(lines, index === 0);
    return workspace ? [workspace] : [];
  });
}

function parseBlock(lines: string[], isFirst: boolean): Workspace | undefined {
  const attributes = new Map(lines.map((line) => splitAttribute(line)));
  const path = attributes.get("worktree");
  if (path === undefined || attributes.has("bare")) return undefined;
  const branchRef = attributes.get("branch");
  return {
    path,
    head: attributes.get("HEAD") ?? "",
    ...(branchRef === undefined ? {} : { branch: branchRef.replace(BRANCH_REF_PREFIX, "") }),
    detached: attributes.has("detached"),
    locked: attributes.has("locked"),
    prunable: attributes.has("prunable"),
    isMain: isFirst,
  };
}

export function loadProtectedWorkspaces(git: Git): Result<Workspace[]> {
  const invalid = { ok: false, reason: "cannot verify the full worktree list" } as const;
  const raw = git.run(["--no-optional-locks", "worktree", "list", "--porcelain", "-z"]);
  if (raw.code !== 0 || raw.stderr || !raw.stdout.endsWith("\0\0")) return invalid;
  const trees: Workspace[] = [];
  const seen = new Set<string>();
  for (const block of raw.stdout.slice(0, -2).split("\0\0")) {
    const lines = block.split("\0");
    const tree = parseBlock(lines, trees.length === 0);
    if (!tree || !isAbsolute(tree.path) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(tree.head)) return invalid;
    if (lines[0] !== "worktree " + tree.path || lines[1] !== "HEAD " + tree.head) return invalid;
    if (lines[2] !== (tree.branch ? "branch " + BRANCH_REF_PREFIX + tree.branch : "detached")) return invalid;
    if (lines.slice(3).some((line) => !/^locked(?: |$)/.test(line)) || lines.length > 4) return invalid;
    try {
      if (realpathSync.native(tree.path) !== tree.path || seen.has(tree.path)) return invalid;
    } catch {
      return invalid;
    }
    seen.add(tree.path);
    trees.push(tree);
  }
  return { ok: true, value: trees };
}

function splitAttribute(line: string): [string, string] {
  const space = line.indexOf(" ");
  return space === -1 ? [line, ""] : [line.slice(0, space), line.slice(space + 1)];
}
