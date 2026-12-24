import type { PullRead } from "../pr/seen-pulls";

// When commits may go to their branch without anybody asking for it.

export interface BranchSeen {
  // Absent: no branch is checked out.
  branch?: string;
  main?: string;
  // The session has the phase, or it gave it back and nobody has it since.
  isYours: boolean;
  pull?: { number: number; state: string; draft: boolean };
  secret?: { commit: string; path: string; why: string };
}

// `reason`: what the session should hear about it.
export type Stays = { reason?: string };

export const SAFE = "Until then they are safe on origin, in the copy of your unsaved work.";

export function whyCommitsStay({ branch, main, isYours, pull, secret }: BranchSeen): Stays | undefined {
  if (!branch || branch === main || !isYours) return {};
  if (pull?.state === "MERGED") return { reason: `PR #${pull.number} of ${branch} is merged, so new commits don't go there. Bring them to the branch the work goes on at. ${SAFE}` };
  if (secret) return { reason: `${secret.commit.slice(0, 7)} has ${secret.path}, which ${secret.why}. So ${branch} isn't pushed by itself. Take it out of the commit, or run spec.ts push when it is none. The copy of your unsaved work has everything else.` };
  if (pull?.state === "OPEN" && !pull.draft) return { reason: `PR #${pull.number} is in review, and each push would start its checks again. So your commits don't go there by themselves. Run spec.ts push once when the work is finished. ${SAFE}` };
  return undefined;
}

// The open one, else the newest. One that nobody has read yet says nothing.
export function pullOf(pulls: ReadonlyMap<number, PullRead>, branch: string | undefined): BranchSeen["pull"] {
  const own = [...pulls.values()].flatMap((read) => read !== "unread" && read.pull.branch === branch ? [read.pull] : []).toSorted((a, b) => b.number - a.number);
  return own.find(({ state }) => state === "OPEN") ?? own[0];
}
