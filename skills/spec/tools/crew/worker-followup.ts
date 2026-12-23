import { readIfPresent } from "../claims/atomic-file";
import { attemptFile } from "./pickup-evidence";
import type { WorkerReservation } from "./worker-ownership";

export const messageFile = (reservation: WorkerReservation) => attemptFile(reservation) + ".message";

// An unreadable or unresolved message keeps the previous shutdown from freeing a slot.
export function observedMessage(reservation: WorkerReservation) {
  try {
    const text = readIfPresent(messageFile(reservation));
    if (text === undefined || /^observed [a-f0-9]{64}$/.test(text)) return text;
  } catch { /* Conservatively retain the slot. */ }
  return null;
}
