import type { CloseFacts, WorkedPhase } from "./facts";
import { keepsWork, openPoints, type OpenPoint } from "./points";

// Where the work is once nothing keeps it here.
export type Where =
  | { kind: "main" }
  | { kind: "pr"; branch: string; pr: number }
  | { kind: "unopened"; branch: string; opensAfter: string[] }
  | { kind: "branch"; branch: string };

// `open` of a session that can close are decisions about work that is safe.
export type CloseVerdict = { kind: "blocked"; open: OpenPoint[] } | { kind: "safe"; where: Where; worked: WorkedPhase[]; open: OpenPoint[] };

export function closeVerdict(facts: CloseFacts): CloseVerdict {
  const open = openPoints(facts), { remote } = facts;
  if (open.some(keepsWork) || remote.kind !== "read" || !remote.worked.ok) return { kind: "blocked", open };
  return { kind: "safe", where: whereOf(facts), worked: remote.worked.value, open };
}

function whereOf({ place, remote, branch }: CloseFacts): Where {
  const pr = remote.kind === "read" ? remote.pr : undefined;
  if (place === "main") return { kind: "main" };
  if (pr?.kind === "none") return pr.group?.openPhases.length ? { kind: "unopened", branch: pr.branch, opensAfter: pr.group.openPhases } : { kind: "branch", branch: pr.branch };
  if (pr?.kind !== "found") return { kind: "branch", branch };
  if (pr.state === "open") return { kind: "pr", branch: pr.branch, pr: pr.number };
  return pr.state === "merged" && !(pr.codeAfterMerge.ok && pr.codeAfterMerge.value) ? { kind: "main" } : { kind: "branch", branch: pr.branch };
}
