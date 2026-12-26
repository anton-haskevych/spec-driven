import { ago } from "../board/cells";
import type { Claim } from "../claims/claim";
import { remoteHolderName, type Holder } from "../claims/holder";
import { claimStatus, holderName, unknownReason, type ClaimContext } from "../claims/rules";
import { isRecent, type Sign } from "../context/last-sign";
import { claimedWork } from "../crew/claimant";
import { cloudLaunch } from "../runtime/identity";
import { giveUpStep } from "../crew/rules/worker-life";

// What `claim take` says about whoever has a phase.

export const TAKE_OVER_HINT = 'say "take it over" to take it anyway';

export function describeTake(outcome: { kind: "taken" | "already-yours" } | { kind: "took-over"; from: Claim }, spec: string, phase: string, context: ClaimContext): string {
  switch (outcome.kind) {
    case "taken":
      return `claim: took ${spec} phase ${phase}`;
    case "already-yours":
      return `claim: ${spec} phase ${phase} is already yours`;
    case "took-over":
      return `claim: took over ${spec} phase ${phase} from ${holderName(outcome.from)} (${claimStatus(outcome.from, context)})`;
  }
}

export function refusedBy(holder: Claim, context: ClaimContext): string {
  const held = `claim refused: ${holder.spec} phase ${holder.phase} is claimed by ${holderName(holder)} in ${holder.workspace}`;
  // A take-over is refused as well while nobody can say whether that session works.
  return claimStatus(holder, context) === "unknown"
    ? held + ". Cannot tell whether it still works: " + unknownReason(holder, context) + ". Next: release it from that session, or try again. " + giveUpStep({ ...claimedWork("", holder), cloud: cloudLaunch(holder.sessionId) }) + "."
    : held + "; " + TAKE_OVER_HINT;
}

export function elsewhereRefusal({ claim, holder }: { claim: Claim; holder: Holder }, now: Date): string {
  const advice = isRecent({ at: claim.claimedAt }, now) ? TAKE_OVER_HINT : 'check recent work on the phase before continuing';
  return `claim refused: ${claim.spec} phase ${claim.phase} is claimed by ${remoteHolderName({ claim, holder })} ${ago(new Date(claim.claimedAt), now)} ago; ${advice}`;
}

// Somebody said "continue", and whoever has it may still sit there.
export function askFirst(held: { claim: Claim; holder: Holder }, sign: Sign, now: Date): string {
  return `claim refused: ${remoteHolderName(held)} showed life on phase ${held.claim.phase} of ${held.claim.spec} ${ago(new Date(sign.at), now)} ago (${sign.what}) and may still be working. Ask first, and ${TAKE_OVER_HINT}`;
}
