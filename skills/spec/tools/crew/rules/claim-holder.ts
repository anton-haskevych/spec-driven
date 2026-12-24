import type { ClaimRow } from "../../claims/claim-row";
import type { EndedHolder } from "../../claims/release-rules";
import type { Liveness } from "../../runtime/liveness";
import { isClaimOn, isSession, occupies, type Crews, type Worker } from "./crews";

// Who holds a claim, for releaseOfEnded. A phase that is given away while somebody works on it is built twice, so the
// crews and their simulator both ask here.

const rowsOf = ({ workers }: Pick<Crews, "workers">, { project, session }: ClaimRow) => workers.filter((worker) => worker.project === project && isSession(worker, session));

// Then nobody has to ask its host.
export const hasItsPlace = (crews: Pick<Crews, "workers">, claim: ClaimRow): boolean => rowsOf(crews, claim).some(occupies);

// `holder` is the session behind the claim as a worker (crew/claimant.ts), and `seen` is what is known of it now.
export function holderOf(crews: Crews, claim: ClaimRow, holder: Worker, seen: Liveness): Omit<EndedHolder, "machine" | "left"> {
  // One that was given up and runs all the same keeps its claim.
  const givenUp = seen.kind === "unknown" && rowsOf(crews, claim).some((row) => row.closing?.givenUp && isClaimOn(claim, row));
  return {
    returning: hasItsPlace(crews, claim),
    liveness: givenUp ? { kind: "ended" } : seen,
    crewGoesOn: givenUp || crews.runs.some(({ id, state }) => id === holder.run && state !== "finished"),
  };
}
