import { releaseEndedClaims, lookAfterPeople } from "../../crew/settle-ended";
import { ownSessionId } from "../../sessions/own";
import { betweenWrites } from "../../workspaces/admission";
import { crewWorkers } from "./crew-workers";
import type { CrewsAtHand } from "./open-crews";
import { executionDeps } from "./runtime";

// For somebody who works without a crew: nobody else would notice that an earlier session of theirs ended. A crew's tick
// does the same for everybody. What can't be told now is asked again the next time somebody opens a spec.
export async function releaseLeftClaims(root: string, { crews, deps = executionDeps() }: CrewsAtHand): Promise<void> {
  if (!crews || crews.notMoved) return;
  const by = ownSessionId(deps.env) ?? "", workers = crewWorkers(crews, root, deps);
  await betweenWrites(async () => {
    await lookAfterPeople({ crews, by, workers });
    await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  }).catch(() => undefined);
}
