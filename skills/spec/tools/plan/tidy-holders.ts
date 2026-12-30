import { NETWORK } from "../core/remote-push";
import { basename } from "node:path";
import { gitFailureReason, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { locateSpecFile } from "../core/spec-folders";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { readPlanChanges } from "../workspaces/plan-changes";
import { scanWorkspaces, type WorkspaceScan } from "../workspaces/scan";

export type TidyHolders = ReadonlyMap<string, readonly string[]>;

export async function tidyHolders(git: Git, runner: AsyncRunner, main: string,
  scope: { spec: string; published: string; pointers: string[] }): Promise<Result<TidyHolders>> {
  const branches = fetchedBranches(git, scope.spec);
  if (!branches.ok) return branches;
  const changes = await readPlanChanges(git, runner, main, scope, branches.value);
  if (!changes.ok) return changes;
  const trees = changes.value.trees.map(({ workspace, committed, edited }) => ({
    name: "tree " + basename(workspace.path), paths: [...committed, ...edited],
  }));
  const byPointer = new Map<string, string[]>();
  for (const { name, paths } of [...trees, ...changes.value.pushed]) {
    for (const path of paths) {
      const pointer = locateSpecFile("/" + path)?.pathInSpec;
      if (!pointer) return { ok: false, reason: "Cannot identify held file " + path };
      const holders = byPointer.get(pointer) ?? [];
      if (!holders.includes(name)) byPointer.set(pointer, [...holders, name]);
    }
  }
  return { ok: true, value: byPointer };
}

function fetchedBranches(git: Git, spec: string): Result<{ name: string; head: string }[]> {
  const patterns = [`feat/${spec}*`, `work/${spec}/*`], tracked = patterns.map(pattern => "refs/remotes/origin/" + pattern);
  const fetched = networkGit(git).run(["fetch", "-q", "--prune", "origin", ...patterns.map((pattern, at) => `+refs/heads/${pattern}:${tracked[at]}`)], NETWORK);
  if (fetched.code !== 0) return { ok: false, reason: `can't fetch the spec's branches: ${gitFailureReason(fetched.stderr)}` };
  const listed = git.out(["for-each-ref", "--format=%(objectname) %(refname:short)", ...tracked]);
  if (!listed.ok) return listed;
  const branches = listed.value.split("\n").filter(Boolean).map(line => {
    const [head, branch] = line.split(" ");
    return { name: "branch " + branch, head: head! };
  });
  return { ok: true, value: branches };
}

export async function allTreeChanges(git: Git, asyncRunner: AsyncRunner, baseSha: string): Promise<Result<WorkspaceScan[]>> {
  // A tree with no commits off base still holds its uncommitted edits.
  const scanned = await scanWorkspaces(git, asyncRunner, baseSha, "all");
  if (!scanned.ok) return { ok: false, reason: `can't read the worktrees: ${scanned.reason}` };
  const { unreadable, unknownBase } = scanned.value.counts;
  if (unreadable + unknownBase > 0) return { ok: false, reason: `${unreadable + unknownBase} worktrees couldn't be read, so their changes are unknown` };
  return { ok: true, value: scanned.value.scans };
}
