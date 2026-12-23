import type { CrewDeps } from "../crew/deps";
import { askCodex, currentReadings, readRecords } from "../crew/held-work";
import { reservationFacts } from "../crew/worker-facts";
import { livenessOf } from "../runtime/liveness";

// How the crew judges the first reserved worker of a project right now.
export async function workerDetails(deps: CrewDeps, repository: string): Promise<string> {
  const records = readRecords(repository);
  if (typeof records === "string") throw Error(records);
  return livenessOf(reservationFacts(currentReadings(deps, repository, await askCodex(deps, repository, records)), records.workers[0]!)).kind;
}
