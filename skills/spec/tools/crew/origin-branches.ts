import type { Git } from "../core/git";
import { remoteGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { fetchPrLists } from "../pr/gh-lists";
import { pinDefault } from "../publish/snapshot";

// Where origin's branches are. A start asks origin itself, a look goes by what was listed last (listed-branches.ts).
export interface OriginTips {
  // Its commit is in this clone.
  tip(branch: string): Result<string>;
  // These refs, each found one with its commit. One that is missing isn't on origin. A refusal says that nobody knows.
  tips(refs: readonly string[]): Result<ReadonlyMap<string, string>>;
}

// What cutting a spec's branch has to know as well.
export interface OriginBranches extends Pick<OriginTips, "tip"> {
  names(): Result<readonly string[]>;
  prs(): Promise<Result<readonly PrRow[]>>;
}

export const askedTips = (git: Git): OriginTips => ({
  tip: (branch) => pinDefault(git, branch, NETWORK),
  tips: (refs) => remoteGit(git).listRefs(refs, NETWORK),
});

const HEADS = "refs/heads/";

export function askedOrigin(git: Git, cwd: string, runner: AsyncRunner): OriginBranches {
  const asked = askedTips(git);
  return {
    tip: asked.tip,
    names() {
      const heads = asked.tips([HEADS + "*"]);
      if (!heads.ok) return { ok: false, reason: `can't list origin's branches (${heads.reason})` };
      return { ok: true, value: [...heads.value.keys()].flatMap((ref) => ref.startsWith(HEADS) ? [ref.slice(HEADS.length)] : []) };
    },
    async prs() {
      const lists = await fetchPrLists(cwd, runner);
      return lists.ok ? { ok: true, value: toPrRows(lists.value.open, lists.value.recent) } : lists;
    },
  };
}
