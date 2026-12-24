import { uncommitted } from "../workspaces/changes";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { AsyncRunner } from "../core/run";
import { prBranch } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { toPrRows } from "../pr/checks/rollup";
import { fetchPrLists } from "../pr/gh-lists";
import { pinDefault } from "../publish/snapshot";
import { loadWorkspaces } from "../workspaces/list";
import type { ExistingBranch } from "./spec-branch-start";

export interface BranchHistory {
  isolated?: true;
  landed(head: string): boolean;
}

// Squash merges leave the original commits outside main. The PR head covers
// earlier commits only when its merge commit is on this project's default branch.
export async function branchHistory(git: Git, cwd: string, runner: AsyncRunner, base: string, spec: string,
  existing: ExistingBranch[]): Promise<BranchHistory | { reason: string }> {
  const ancestor = (head: string, tip: string) => git.run(["merge-base", "--is-ancestor", head, tip]).code === 0;
  const branch = prBranch(spec, DEFAULT_PR_GROUP);
  const old = existing.find(row => row.branch === branch);
  if (!old) return { landed: head => ancestor(head, base) };
  const lists = await fetchPrLists(cwd, runner);
  if (!lists.ok) return { reason: "Cannot verify prior PRs for " + branch };
  const rows = toPrRows(lists.value.open, lists.value.recent, []);
  if (rows.some(row => row.branch === branch && row.state === "OPEN"))
    return { reason: "An open PR still uses " + branch };
  const merged = rows.filter(row => row.state === "MERGED" && (row.branch === branch || row.branch.startsWith(branch + "-pr-")));
  const landed = (head: string) => ancestor(head, base) || merged.some(row =>
    row.headRefOid && validClaimSha(row.headRefOid) && row.mergeCommit && validClaimSha(row.mergeCommit)
    && ancestor(head, row.headRefOid) && ancestor(row.mergeCommit, base));
  if (old.where.includes("origin")) {
    const remote = pinDefault(git, branch, NETWORK);
    if (!remote.ok || !landed(remote.value)) return { reason: "Unverified work on origin/" + branch };
  }
  if (old.where.includes("local branch") && !landed("refs/heads/" + branch))
    return { reason: "Unmerged work on " + branch };
  const trees = loadWorkspaces(git);
  if (!trees.ok) return { reason: trees.reason };
  for (const tree of trees.value.filter(t => t.branch === branch)) {
    const edits = uncommitted(git, tree.path);
    if (!edits.ok || edits.value.paths.length || !landed(tree.head)) return { reason: "Preserve pending work in " + tree.path };
  }
  return { isolated: true, landed };
}
