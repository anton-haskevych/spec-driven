import { rmSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { parseJson } from "../core/json";
import { writeAtomically } from "../core/session-state";
import { isOwner, ownerIn, ownerNow, processTable, type Owner, type OwnerState } from "./process-owner";

// Who holds a file that has to end with its process. The record lies beside it, under a key that no other process ever uses.

const RECORD = "lock-owner-";

const recordFile = (dir: string, key: string) => join(dir, RECORD + key + ".json");

let own: Owner | undefined;

// Written before what it describes. Without a readable process list nothing is recorded, and then nobody can clear it.
export function recordOwner(dir: string, key: string): void {
  try {
    const rows = own ? undefined : processTable();
    own ??= rows && ownerIn(rows);
    if (own) writeAtomically(recordFile(dir, key), JSON.stringify(own));
  } catch { /* what it describes holds without a record */ }
}

export function forgetOwner(dir: string, key: string): void {
  rmSync(recordFile(dir, key), { force: true });
}

export function recordedOwner(dir: string, key: string): Owner | undefined {
  const saved = parseJson(readIfPresent(recordFile(dir, key)) ?? "");
  return isOwner(saved) ? saved : undefined;
}

export function recordedState(dir: string, key: string): OwnerState {
  const owner = recordedOwner(dir, key);
  return owner ? ownerNow(owner) : { kind: "held", reason: "no record of who left it" };
}
