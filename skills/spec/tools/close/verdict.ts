import type { CloseFacts, RemoteFacts, WorkedPhase } from "./facts";
import { keepsWork, type OpenPoint } from "./open-point";
import { openPoints } from "./points";

// Where the work is once nothing keeps it here.
export type Where =
  | { kind: "main" }
  | { kind: "pr"; branch: string; pr: number }
  | { kind: "unopened"; branch: string; opensAfter: string[] }
  | { kind: "branch"; branch: string };

// `open` of a session that can close are decisions about work that is safe.
export type CloseVerdict =
  | { kind: "blocked"; open: OpenPoint[] }
  // `isLeaving`: some of the work is only here yet, and the sender brings it there.
  | { kind: "safe"; followUps?: string[]; where: Where; isLeaving: boolean; worked: WorkedPhase[]; open: OpenPoint[] }
  // What is in the folder is somebody else's now, so nothing about it is judged.
  | { kind: "passed-on"; why: string; worked: WorkedPhase[]; open: [] };

export function closeVerdict(facts: CloseFacts): CloseVerdict {
  const open = openPoints(facts), { remote } = facts;
  if (open.some(keepsWork) || remote.kind !== "read" || !remote.worked.ok) return { kind: "blocked", open };
  return { kind: "safe", where: whereOf(facts), isLeaving: isLeaving(remote), worked: remote.worked.value, open, ...(remote.followUps?.length && { followUps: remote.followUps }) };
}

const isLeaving = ({ board, unpushed, publishing }: RemoteFacts): boolean => !!publishing?.length || (board.ok && board.value?.state === "unsent") || (unpushed.ok && unpushed.value.leaves !== undefined);

// What this session worked on, once it has nothing of the spec any more.
export const handedOff = ({ remote }: CloseFacts): WorkedPhase[] =>
  remote.kind === "read" && remote.worked.ok ? remote.worked.value.map((phase) => ({ ...phase, isHeld: false })) : [];

function whereOf({ place, remote, branch }: CloseFacts): Where {
  const pr = remote.kind === "read" ? remote.pr : undefined;
  if (place === "main") return { kind: "main" };
  if (pr?.kind === "none") return pr.group?.openPhases.length ? { kind: "unopened", branch: pr.branch, opensAfter: pr.group.openPhases } : { kind: "branch", branch: pr.branch };
  if (pr?.kind !== "found") return { kind: "branch", branch };
  if (pr.state === "open") return { kind: "pr", branch: pr.branch, pr: pr.number };
  return pr.state === "merged" && !(pr.codeAfterMerge.ok && pr.codeAfterMerge.value) ? { kind: "main" } : { kind: "branch", branch: pr.branch };
}
