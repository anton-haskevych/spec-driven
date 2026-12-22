import type { ExecutionFacts } from "../../../crew/worker-observation";
import type { CrewLine } from "./crew-line";

interface CloseOutFacts extends ExecutionFacts {
  crewLine?: CrewLine;
}

// `lane`: the worker's PR group is a lane, whose work ships in the final PR, never a PR of its own.
export interface Publication {
  head: string;
  pruned?: true;
  mergedPr?: number;
  main?: string;
  integration?: string;
  claim?: string;
}

export type CloseOut = { kind: "ok"; publication?: Publication; report: string; failedStart?: true; repeat?: boolean; crewLine?: CrewLine; lane?: true } | { kind: "missing"; missing: string[] }
  | { kind: "waiting"; claim: string } | { kind: "waiting"; deployment: string };

export function closeOutVerdict(facts: CloseOutFacts): CloseOut {
  if (facts.tree === undefined) return { kind: "missing", missing: ["its tree (session gone, no claim)"] };
  const missing = [
    facts.dirty ? `uncommitted changes in ${facts.tree}` : undefined,
    facts.pushed ? undefined : facts.lane ? `commits not merged back → merge-back ${facts.lane.spec} --push` : "commits not on origin",
    facts.handedOff ? undefined : "no [handoff] commit since launch",
    facts.claimLive ? "claim still live" : undefined,
  ].filter((item) => item !== undefined);
  if (missing.length > 0) return { kind: "missing", missing };
  return { kind: "ok", report: facts.crewLine?.raw ?? (facts.summary?.trim() || "handoff verified"), ...(facts.lane ? { lane: true as const } : {}) };
}

// A babysitter idle on `pr wait` reads done in the roster; its live PR claim says it is waiting.
export function babysitterVerdict(group: string, claimLive: boolean, lastTurn: string): CloseOut {
  if (claimLive) return { kind: "waiting", claim: `pr-${group}` };
  const lastLine = lastTurn.trim().split("\n").at(-1)?.trim();
  return { kind: "ok", report: lastLine || "(no final message)" };
}

