import { realpathSync } from "node:fs";
import type { CrewDeps } from "./deps";
import { heldWork, readRecords } from "./held-work";
import { reservationOf } from "./reservations-document";

// A crew worker that was sent to this folder and has not ended. Its launch saved the folder's commit.
export function workerSentTo(deps: CrewDeps, commonDir: string, folder: string): string | undefined {
  const repository = realpathSync.native(commonDir);
  const records = readRecords(repository);
  if (typeof records === "string") return "nobody can tell whether a crew worker starts here";
  const sent = records.workers.map(reservationOf).filter(({ cwd, checkout }) => cwd === folder && checkout !== undefined);
  if (sent.length === 0) return undefined;
  const { holds } = heldWork(deps, repository, records);
  return sent.some(({ launchKey }) => holds.some((hold) => hold.launchKey === launchKey)) ? "a crew worker was sent here" : undefined;
}
