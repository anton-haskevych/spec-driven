import { lstatSync } from "node:fs";
import { join } from "node:path";
import { acquireClaimLock, changeIfUnchanged, createExclusive, readIfPresent } from "../claims/atomic-file";

const fence = (directory: string) => "fifo-v1 " + directory;

export function settleResumeToken(directory: string, token: string) {
  const path = join(directory, "crew-capacity.lock");
  const before = readIfPresent(path);
  if (before === fence(directory)) return true;
  if (before === undefined) return createExclusive(path, fence(directory), crypto.randomUUID());
  return before === token && changeIfUnchanged(path, token, fence(directory));
}

// A manifest bump would prevent pinned workers from releasing their claims.
export function capacityLock(directory: string, enable = false) {
  const legacy = join(directory, "crew-capacity");
  const path = legacy + ".lock";
  const marker = fence(directory);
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
