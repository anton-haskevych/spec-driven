import { realpathSync } from "node:fs";
import { livenessOf } from "../runtime/liveness";
import type { CrewDeps } from "./deps";
import { currentReadings, readRecords } from "./held-work";
import { receiptId, reservationOf, type ReservedWorker } from "./reservations-document";
import { reservationFacts } from "./worker-facts";

// A crew worker that was sent to this folder and has not ended. Its launch saved the folder's commit.
export function workerSentTo(deps: CrewDeps, commonDir: string, folder: string): string | undefined {
  const repository = realpathSync.native(commonDir);
  const records = readRecords(repository);
  if (typeof records === "string") return "nobody can tell whether a crew worker starts here";
  const sent = records.workers.filter((row) => {
    const { cwd, checkout } = reservationOf(row);
    return cwd === folder && checkout !== undefined;
  });
  if (sent.length === 0) return undefined;
  const readings = currentReadings(deps, repository);
  const launchedAt = (row: ReservedWorker) => records.launches.find(({ id }) => id === receiptId(row))?.at;
  return sent.some((row) => livenessOf(reservationFacts(readings, row, launchedAt(row))).kind !== "ended") ? "a crew worker was sent here" : undefined;
}
