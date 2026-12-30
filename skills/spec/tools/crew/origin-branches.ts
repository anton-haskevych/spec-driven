import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { fetchPrLists } from "../pr/gh-lists";
import { pinDefault } from "../publish/snapshot";

// What cutting a spec's branch has to know of origin. A start asks origin itself, a look goes by what was listed last
// (listed-branches.ts).
export interface OriginBranches {
  names(): Result<readonly string[]>;
  // Its commit is in this clone.
  tip(branch: string): Result<string>;
  prs(): Promise<Result<readonly PrRow[]>>;
}

export function askedOrigin(git: Git, cwd: string, runner: AsyncRunner): OriginBranches {
  return {
    names() {
      const heads = networkGit(git).out(["ls-remote", "--heads", "origin"], NETWORK);
      if (!heads.ok) return { ok: false, reason: `can't list origin's branches (${heads.reason})` };
      return { ok: true, value: heads.value.split("\n").flatMap((line) => line.split("\trefs/heads/")[1] ?? []) };
    },
    tip: (branch) => pinDefault(git, branch, NETWORK),
    async prs() {
      const lists = await fetchPrLists(cwd, runner);
      return lists.ok ? { ok: true, value: toPrRows(lists.value.open, lists.value.recent) } : lists;
    },
  };
}
