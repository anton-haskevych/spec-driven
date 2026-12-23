import type { Result } from "../core/result";
import { bookkeeping, change } from "../hub/change";
import { giveBack, holding, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { crewsAtWork } from "./crew-store";

// The coordinator looks after every running crew of this computer. It has its turn as long as it renews this lease, and
// nothing else proves that it runs.
export const COORDINATOR = "coordinator";

// Long enough for a computer that is busy. A wait looks for itself after it.
const TURN_MS = 30_000;

export function isCoordinated(hub: Hub, now: number): boolean {
  const held = read(hub, (db) => holding(db, COORDINATOR, now) !== undefined);
  return held.ok && held.value;
}

// Nothing while somebody has it. Only a newer plugin takes it away, because an older one may be gone from the disk.
export function takeTurn(hub: Hub, version: string, now: number): Result<Lease | undefined> {
  return bookkeeping.takeLease(hub, COORDINATOR, `${version} ${crypto.randomUUID()}`, now, TURN_MS, (holder) => isNewer(version, holder.split(" ")[0]!));
}

const isNewer = (version: string, other: string) => Bun.semver.satisfies(other, "*") && Bun.semver.order(version, other) > 0;

export function keepsTurn(hub: Hub, turn: Lease, now: number): boolean {
  const renewed = bookkeeping.renewLease(hub, turn, now, TURN_MS);
  return renewed.ok && renewed.value;
}

// Refused while a crew is at work. One that starts right now finds the turn taken and counts on it.
export function leavesTurn(hub: Hub, turn: Lease): boolean {
  return change(hub, (db) => {
    if (crewsAtWork(db).length) return { ok: false, reason: "a crew is at work" };
    giveBack(db, turn);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }).ok;
}
