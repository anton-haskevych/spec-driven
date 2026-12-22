import { hostname } from "node:os";
import { basename } from "node:path";
import type { ClaudeJob, ClaudeWorkers } from "../runtime/worker-readings";
import { legacyClaudeRef } from "../sessions/own";
import { reservationContext, runIdentity } from "./background-admission";
import type { CrewDeps, RunFileStore } from "./deps";
import { readRecords } from "./held-work";
import { recordedIds } from "./holds";
import { workerTitle, type ReservedWorker } from "./reservations-document";
import { updateBackground } from "./reservations";
import { settledLongEnough } from "./worker-facts";
import type { StartingWorker } from "./worker-ownership";

// The job a reservation without a worker id was sent for: same name and folder, and created after it. Two of them
// prove nothing, and neither does a list that could not be read in full.
export function lostJob({ reservation: r }: StartingWorker, { jobs, jobsUnread }: ClaudeWorkers, known: ReadonlySet<string>): { id: string; job: ClaudeJob } | undefined {
  if (jobsUnread || r.source.runtime !== "claude" || !r.dispatchedAt) return;
  const sent = Date.parse(r.dispatchedAt);
  const found = [...jobs].flatMap(([id, job]) => "sessionId" in job && !known.has(id) && job.name === workerTitle(r.target)
    && job.cwd === r.cwd && Date.parse(job.createdAt ?? "") >= sent ? [{ id, job }] : []);
  return found.length === 1 ? found[0] : undefined;
}

const withoutId = (row: ReservedWorker): row is StartingWorker => "reservation" in row && row.state === "outcome-unknown" && !row.session && !row.backgroundId;

// A worker can start although the launcher stopped before saving its id. With the id it is judged like any other.
export async function adoptLostReplies(store: RunFileStore, deps: CrewDeps, text: string, repository: string): Promise<void> {
  const current = runIdentity(store, text, deps.machine?.host ?? hostname());
  const records = current && readRecords(repository);
  if (!current || !records || typeof records === "string") return;
  const lost = records.workers.filter(withoutId).filter(({ reservation: r }) => r.run === basename(store.path)
    && r.generation === current.generation && r.machine === current.owner.machine);
  if (!lost.length) return;
  const known = recordedIds(records);
  const workers = deps.workers.claude();
  for (const row of lost) {
    const found = lostJob(row, workers, known);
    // Its launcher may be about to save the id itself.
    if (found && settledLongEnough(found.job.createdAt, deps.now()))
      await updateBackground(reservationContext(store, deps, current, text), row, { ...row, backgroundId: found.id, session: legacyClaudeRef(found.job.sessionId) });
  }
}
