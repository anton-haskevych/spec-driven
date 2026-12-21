import { readIfPresent } from "../claims/atomic-file";
import { attemptFile } from "./pickup-evidence";
import type { WorkerHandle } from "./worker-ownership";

export const messageFile = (handle: WorkerHandle) => attemptFile(handle.reservation) + ".message";

export type StoppedWorker = WorkerHandle & { observedMessage?: string };

// An unreadable or unresolved message keeps the previous shutdown from freeing a slot.
export function observedMessage(handle: WorkerHandle) {
  try {
    const text = readIfPresent(messageFile(handle));
    if (text === undefined || /^observed [a-f0-9]{64}$/.test(text)) return text;
  } catch { /* Conservatively retain the slot. */ }
  return null;
}
