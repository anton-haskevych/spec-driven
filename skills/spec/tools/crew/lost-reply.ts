import { hostname } from "node:os";
import { basename } from "node:path";
import { momentsAgo } from "../runtime/liveness";
import { legacyClaudeRef } from "../sessions/own";
import { reservationContext, runIdentity } from "./background-admission";
import type { CrewDeps, RunFileStore } from "./deps";
import { readRecords } from "./held-work";
import { recordedIds } from "./holds";
import { exitedPreparation } from "../workspaces/interrupted-launch";
import { workerTitle, type ReservedWorker } from "./reservations-document";
import { updateBackground } from "./reservations";
import type { StartingWorker } from "./worker-ownership";

const withoutId = (row: ReservedWorker): row is StartingWorker => "reservation" in row && row.state === "outcome-unknown" && !row.session && !row.backgroundId;

// A worker can start although the launcher stopped before saving its id. With the id it is judged like any other.
export async function adoptLostReplies(store: RunFileStore, deps: CrewDeps, text: string, repository: string): Promise<void> {
  const current = runIdentity(store, text, deps.machine?.host ?? hostname());
  const records = current && readRecords(repository);
  if (!current || !records || typeof records === "string") return;
  const lost = records.workers.filter(withoutId).filter(({ reservation: r }) => r.source.runtime === "claude" && r.run === basename(store.path)
    && r.generation === current.generation && r.machine === current.owner.machine);
  if (!lost.length) return;
  const known = recordedIds(records);
  for (const row of lost) {
    const { target, cwd, dispatchedAt: sentAt, launcher } = row.reservation;
    const exited = !!launcher && exitedPreparation(repository, launcher, deps.runner);
    const start = await deps.hosts.claude.find({ title: workerTitle(target), cwd, sentAt, others: known }, exited);
    const found = start.kind === "found" ? start.worker : undefined;
    // Its launcher may be about to save the id itself.
    if (found?.sessionId && !momentsAgo(found.createdAt, deps.now()))
      await updateBackground(reservationContext(store, deps, current, text), row, { ...row, backgroundId: found.id, session: legacyClaudeRef(found.sessionId) });
  }
}
