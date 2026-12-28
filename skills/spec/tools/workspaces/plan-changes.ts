import { existsSync } from "node:fs";
import { join } from "node:path";
import { fullCommit } from "../core/commit";
import { gitFailureReason, type Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Result } from "../core/result";
import { limited, type AsyncRunner } from "../core/run";
import { specRoots } from "../core/spec-folders";
import { loadWorkspaces, type Workspace } from "./list";
import { SCAN_CONCURRENCY } from "./scan";

interface Scope {
  spec: string;
  published: string;
  pointers?: readonly string[];
}

interface Comparison {
  baseline: string;
  before: string[];
  current: string[];
  committed: string[];
}

export interface PlanChanges extends Comparison {
  workspace: Workspace;
  edited: string[];
}

function pathspecs(roots: string[], pointers?: readonly string[]) {
  return roots.flatMap(root => pointers ? pointers.map(file => root + "/" + file) : [root])
    .map(path => ":(top,literal)" + path);
}

async function readGit(runner: AsyncRunner, cwd: string, command: string, ...args: string[]): Promise<string> {
  const result = await runner.run(["git", "--no-optional-locks", command, ...args], { cwd, timeoutMs: 10_000, boundOutput: true });
  const { code, stdout, stderr } = result;
  if (code || stderr || stdout.includes("\uFFFD") || (stdout && command !== "merge-base" && !stdout.endsWith("\0")))
    throw Error(`git ${command} failed in ${cwd}: ${gitFailureReason(stderr) || (code ? "exit " + code : "incomplete output")}`);
  return stdout;
}

const paths = (text: string) => text.split("\0").filter(Boolean);

async function committedRoots(runner: AsyncRunner, cwd: string, commit: string, scope: Scope) {
  const list = (...args: string[]) => readGit(runner, cwd, "ls-tree", "--full-tree", "-d", "-z", "--name-only", commit, ...args);
  const top = paths(await list()).filter(dir => !dir.startsWith("."));
  const root = "docs/specs/" + scope.spec;
  const candidates = new Set([root, scope.published, ...top.map(dir => dir + "/" + root)]);
  return paths(await list("--", ...pathspecs([...candidates])));
}

function comparisons(runner: AsyncRunner, main: string, scope: Scope) {
  const byCommit = new Map<string, Promise<string[]>>();
  const byHead = new Map<string, Promise<Comparison>>();
  function roots(cwd: string, commit: string) {
    const result = byCommit.get(commit) ?? committedRoots(runner, cwd, commit, scope);
    byCommit.set(commit, result);
    return result;
  }
  async function compare(cwd: string, head: string): Promise<Comparison> {
    if (!fullCommit(head)) throw Error("Cannot identify HEAD in " + cwd);
    const baseline = head === main ? main : (await readGit(runner, cwd, "merge-base", "--all", main, head)).trim();
    if (!fullCommit(baseline)) throw Error("No unique merge base in " + cwd);
    const [before, current] = await Promise.all([roots(cwd, baseline), roots(cwd, head)]);
    const targets = pathspecs([...new Set([...before, ...current])], scope.pointers);
    const committed = baseline === head || !targets.length ? [] :
      paths(await readGit(runner, cwd, "diff", "--name-only", "--no-renames", "-z", baseline, head, "--", ...targets));
    return { baseline, before, current, committed };
  }
  return (cwd: string, head: string) => {
    const result = byHead.get(head) ?? compare(cwd, head);
    byHead.set(head, result);
    return result;
  };
}

async function editedPaths(runner: AsyncRunner, cwd: string, current: string[], scope: Scope) {
  const disk = specRoots(cwd).map(root => root + "/" + scope.spec).filter(path => existsSync(join(cwd, path)));
  const targets = pathspecs([...new Set([...current, ...disk])], scope.pointers);
  if (!targets.length) return [];
  const raw = await readGit(runner, cwd, "status", "--porcelain", "--no-renames", "-z", "--untracked-files=all", "--", ...targets);
  if (paths(raw).some(row => /^(?:.U|U.|AA|DD) /.test(row))) throw Error("Unresolved plan conflict in " + cwd);
  return parsePorcelainZ(raw);
}

export async function readPlanChanges(git: Git, asyncRunner: AsyncRunner, main: string, scope: Scope,
  branches: readonly { name: string; head: string }[] = []): Promise<Result<{ trees: PlanChanges[]; pushed: { name: string; paths: string[] }[] }>> {
  const listed = loadWorkspaces(git);
  if (!listed.ok) return listed;
  const runner = limited(asyncRunner, SCAN_CONCURRENCY);
  const compare = comparisons(runner, main, scope);
  const live = listed.value.filter(tree => !tree.prunable);
  try {
    const trees = await Promise.all(live.map(async workspace => {
      const comparison = await compare(workspace.path, workspace.head);
      const edited = await editedPaths(runner, workspace.path, comparison.current, scope);
      return { workspace, ...comparison, edited };
    }));
    const pushed = await Promise.all(branches.map(async ({ name, head }) => {
      const cwd = live[0]?.path;
      if (!cwd) throw Error("No checkout to compare " + name);
      return { name, paths: (await compare(cwd, head)).committed };
    }));
    return { ok: true, value: { trees, pushed } };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}
