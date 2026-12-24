import type { PullRead } from "../pr/seen-pulls";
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

// The open one, else the newest. One that nobody has read yet says nothing.
export function pullOf(pulls: ReadonlyMap<number, PullRead>, branch: string | undefined): BranchSeen["pull"] {
  const own = [...pulls.values()].flatMap((read) => read !== "unread" && read.pull.branch === branch ? [read.pull] : []).toSorted((a, b) => b.number - a.number);
  return own.find(({ state }) => state === "OPEN") ?? own[0];
}
