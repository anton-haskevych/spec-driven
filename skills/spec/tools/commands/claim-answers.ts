import { claimStatus, holderName, unknownReason, type ClaimContext } from "../claims/rules";
import type { Claim, TakeOutcome } from "../claims/store";
import { claimedWork } from "../crew/claimant";
import { giveUpStep } from "../crew/rules/worker-life";

// What `claim take` says about whoever has a phase.

export const TAKE_OVER_HINT = 'say "take it over" to take it anyway';

export function describeTake(outcome: TakeOutcome, spec: string, phase: string, context: ClaimContext): string {
  switch (outcome.kind) {
    case "taken":
      return `claim: took ${spec} phase ${phase}`;
    case "already-yours":
      return `claim: ${spec} phase ${phase} is already yours`;
    case "took-over":
      return `claim: took over ${spec} phase ${phase} from ${holderName(outcome.from)} (${claimStatus(outcome.from, context)})`;
    case "held":
      return refusedBy(outcome.by, spec, phase, context);
  }
}

export function refusedBy(holder: Claim | "unreadable", spec: string, phase: string, context: ClaimContext): string {
  if (holder === "unreadable") return `claim refused: ${spec} phase ${phase} has an unreadable claim file; remove it if no session holds it`;
  const held = `claim refused: ${spec} phase ${phase} is claimed by ${holderName(holder)} in ${holder.workspace}`;
  // A take-over is refused as well while nobody can say whether that session works.
  return claimStatus(holder, context) === "unknown"
    ? held + ". Cannot tell whether it still works: " + unknownReason(holder, context) + ". Next: release it from that session, or try again. " + giveUpStep(claimedWork("", holder)) + "."
    : held + "; " + TAKE_OVER_HINT;
}
