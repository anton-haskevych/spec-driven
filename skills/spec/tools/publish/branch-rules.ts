import type { BranchPull } from "../pr/seen-pulls";
import { SAFE, type Held, type InTheWay } from "../sessions/saved-edits-rules";

// When commits may go to their branch without anybody asking for it.

export interface BranchSeen {
  // Absent: no branch is checked out.
  branch?: string;
  main?: string;
  // The session has the phase, or it gave it back and nobody has it since.
  isYours: boolean;
  pull?: { number: number; state: string; draft: boolean };
  // The commit that nothing sends by itself.
  held?: Held;
}

// "quiet": they stay, and the session doesn't have to hear it.
export function whyCommitsStay({ branch, main, isYours, pull, held }: BranchSeen): InTheWay | "quiet" | undefined {
  if (!branch || branch === main || !isYours) return "quiet";
  if (pull?.state === "MERGED") return { reason: `PR #${pull.number} of ${branch} is merged, so new commits don't go there. Bring them to the branch the work goes on at.`, ifCopied: SAFE };
  if (held) return { reason: `${held.what}. So ${branch} isn't pushed by itself. ${held.wayOut}.`, ifCopied: "The copy of your unsaved work has everything else." };
  if (pull?.state === "OPEN" && !pull.draft) return { reason: `PR #${pull.number} is in review, and each push would start its checks again. So your commits don't go there by themselves. Run spec.ts push once when the work is finished.`, ifCopied: SAFE };
  return undefined;
}

// The PR that decides about a branch, of those with its name: the open one, else the newest merged one while the branch lacks its
// merge, else a closed one that is newer. What nobody knows, the merge or the default branch, never lets a merged one go.
export function pullOf(pulls: readonly BranchPull[], main: string | undefined, hasMerge: (merge: string) => boolean): BranchPull | undefined {
  const own = pulls.filter(({ fork, state, base }) => !fork && (state !== "MERGED" || !base || !main || base === main)).toSorted((a, b) => b.number - a.number);
  const open = own.find(({ state }) => state === "OPEN"), merged = own.find(({ state }) => state === "MERGED");
  if (open) return open;
  if (merged && !(merged.mergeCommit && hasMerge(merged.mergeCommit))) return merged;
  return own[0] === merged ? undefined : own[0];
}
