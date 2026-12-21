import { lstatSync } from "node:fs";
import { join } from "node:path";
import { acquireClaimLock, createExclusive, readIfPresent } from "../claims/atomic-file";

// Keep the membership readable by pinned workers completing their assignments.
// Older allocators require exclusive creation at this exact path on every start.
export function capacityLock(directory: string, enable = false) {
  const legacy = join(directory, "crew-capacity");
  const path = legacy + ".lock";
  const marker = "fifo-v1 " + directory;
  const upgraded = () => lstatSync(path, { throwIfNoEntry: false })?.isFile() && readIfPresent(path) === marker;
  if (!upgraded()) {
    if (!enable) return acquireClaimLock(legacy);
    if (!createExclusive(path, marker, crypto.randomUUID()) && !upgraded()) {
      const recovered = acquireClaimLock(legacy);
      if (!recovered) return;
      recovered.release();
      if (!createExclusive(path, marker, crypto.randomUUID()) && !upgraded()) return;
    }
  }
  const lock = acquireClaimLock(legacy + "-fifo");
  if (!lock) return;
  if (!upgraded()) {
    lock.release();
    return;
  }
  return { ...lock, current: () => lock.current() && !!upgraded() };
}
