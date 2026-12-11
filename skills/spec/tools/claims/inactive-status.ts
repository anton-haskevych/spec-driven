import type { SpecState } from "../core/spec-state";

export interface InactiveClaimContext {
  worktrees: ReadonlySet<string>;
  baseStates: ReadonlyMap<string, SpecState>;
}

export function inactiveClaimStatus(claim: { spec: string; phase: string; workspace: string }, context: InactiveClaimContext): "done" | "gone" | "closed" {
  if (context.baseStates.get(claim.spec)?.phases.some((phase) => phase.id === claim.phase && phase.done)) return "done";
  return context.worktrees.has(claim.workspace) ? "closed" : "gone";
}
