import { originTip } from "../core/local-commits";
import type { Git } from "../core/git";
import type { Shared } from "../sync/shared";

// Main as the last round found it. This clone can be ahead of that, right after it published something itself.
// `has`: whether its commit is here, or can be brought. Where this clone's own origin/main is, there is nothing to ask.
export function newestMain(git: Git, branch: string, main: Shared["main"], has: (git: Git, sha: string) => boolean): { sha?: string; fromRound: boolean } {
  const own = originTip(git, branch);
  const tip = main?.name === branch ? main.tip : undefined;
  const ahead = tip !== undefined && own.ok && own.value !== tip && git.run(["merge-base", "--is-ancestor", tip, own.value]).code === 0;
  if (tip !== undefined && !ahead && ((own.ok && own.value === tip) || has(git, tip))) return { sha: tip, fromRound: true };
  return { ...(own.ok && own.value && { sha: own.value }), fromRound: ahead };
}
