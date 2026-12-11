import { flightPrFor, type FlightPrInputs } from "./flight-pr";
import type { FlightRow } from "./model";
import type { RuntimeClaimView } from "./runtime-attribution";
import type { RuntimeFlightRow } from "./runtime-flight";
import type { RuntimeSessionJoin } from "./runtime-joins";

export interface RuntimePrInputs extends Omit<FlightPrInputs, "claims"> {
  claims: readonly RuntimeClaimView[];
}

export type RuntimePrFlightRow<Claim extends RuntimeClaimView> = RuntimeSessionJoin<Omit<FlightRow, "session">, Claim>;

export function attachRuntimePrs<Claim extends RuntimeClaimView>(
  rows: readonly RuntimeFlightRow<Claim>[], inputs: RuntimePrInputs,
): RuntimePrFlightRow<Claim>[] {
  if (inputs.prs === "local") return [...rows];
  const attach = flightPrFor(inputs);
  return rows.map((joined) => ({ ...joined, row: attach(joined.row) }));
}
