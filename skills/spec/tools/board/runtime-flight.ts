import { remoteHolderName, type Holder } from "../claims/remote-payload";
import type { ClaimStatus } from "../claims/rules";
import { sessionLabel } from "../sessions/label";
import type { PhaseActivity } from "./activity";
import { flightTargets, type FlightScope, type FlightTargetRow } from "./flight-targets";
import type { RuntimeClaimView } from "./runtime-attribution";
import { attachRuntimeSessions, type RuntimeSessionJoin, type RuntimeSessionJoinInputs } from "./runtime-joins";

type FlightClaim = RuntimeClaimView & ({ status: "remote"; holder: Holder } | { status: Exclude<ClaimStatus, "remote"> });

export interface RuntimeFlightInputs<Claim extends FlightClaim> extends FlightScope, RuntimeSessionJoinInputs<Claim> {}

export type RuntimeFlightRow<Claim extends RuntimeClaimView = RuntimeClaimView> = RuntimeSessionJoin<FlightTargetRow, Claim>;

export function runtimeFlightRows<Claim extends FlightClaim>(
  activity: ReadonlyMap<string, PhaseActivity>, inputs: RuntimeFlightInputs<Claim>,
): RuntimeFlightRow<Claim>[] {
  const targets = flightTargets(activity, inputs.claimsByPhase, inputs, runtimeHolderName);
  return attachRuntimeSessions(targets, inputs);
}

export function runtimeHolderName(held: FlightClaim): string {
  return held.status === "remote" ? remoteHolderName(held) : sessionLabel(held.claim.sessionName, held.claim.ref.id);
}
