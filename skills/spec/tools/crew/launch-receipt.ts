import { isDeepStrictEqual } from "node:util";
import { readReservations } from "./machine-participants";
import { receiptId, workerTitle, reservationOf } from "./reservations-document";
import { changeIfUnchanged } from "../claims/atomic-file";
import { sectionLines, withSection } from "../core/markdown-sections";
import { isoTimestamp } from "../core/schedule";
import { crewHost, crewId } from "../runtime/crew-host";
import type { CrewDeps, RunFileStore } from "./deps";
import { recordNativeJob, type ReservationContext } from "./reservations";
import { consumePickup } from "./retirement";
import { parseRunFile, withLaunched, withLog, type LaunchedEntry } from "./run-state";
import type { StartingWorker, WorkerReservation } from "./worker-ownership";

export function recordedLaunch(reservation: WorkerReservation, id: string) {
  return readReservations(reservation.repository)?.some(row =>
    receiptId(row) === id && isDeepStrictEqual(reservationOf(row), reservation));
}

export function appendReceipt(store: RunFileStore, text: string, entry: LaunchedEntry, review?: string, replaces: readonly LaunchedEntry[] = []) {
  // The rows of ended workers were chosen before the send. A row that changed since then refuses here.
  const prior = parseRunFile(text).launched.filter(e => !replaces.some(old => isDeepStrictEqual(old, e)));
  if (prior.some(e => e.id === entry.id || e.title === entry.title)) return false;
  const recorded = review ? withSection(text, "Review launches", [...sectionLines(text, "Review launches"), "- " + review]) : text;
  const current = consumePickup(recorded, [entry]);
  const next = withLog(withLaunched(current, [...prior, entry]), [entry.at + " launched " + entry.id + " · " + entry.title + replaces.map(old => " · replaces " + old.id + ", which is not running").join("")]);
  return changeIfUnchanged(store.path, text, next) && next;
}

export async function recoverReceipt(ctx: ReservationContext, row: StartingWorker, deps: CrewDeps, store: RunFileStore, text: string,
  replaces: readonly LaunchedEntry[]) {
  const host = crewHost();
  const { reservation, inputDigest, session } = row;
  if (!host || !inputDigest || !session || session.source.runtime !== "codex") return false;
  const id = crewId(session);
  const title = workerTitle(reservation.target);
  if (parseRunFile(text).launched.some(e => e.id === id || (e.title === title && !replaces.some(old => isDeepStrictEqual(old, e))))) return false;
  // The thread proves by its first input that it is this launch. What the worker did since then, such as a commit or
  // its claim, does not change that.
  const turn = await host.recoverTurn?.(session, reservation.cwd, title, inputDigest);
  if (!turn) return false;
  const saved = await recordNativeJob(ctx, row, { state: "owned", handle: { reservation, session, turn } });
  if (!saved.ok) return false;
  return appendReceipt(store, text, { id, title, at: reservation.dispatchedAt ?? isoTimestamp(deps.now()) }, reservation.checkout?.review, replaces);
}
