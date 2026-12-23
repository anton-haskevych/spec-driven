import { read, type Hub } from "../hub/open";

// The coordinator looks after every running crew of this computer. It has its turn as long as it renews this lease.
export const COORDINATOR = "coordinator";

export function isCoordinated(hub: Hub, now: number): boolean {
  const held = read(hub, (db) => db.query("SELECT 1 FROM leases WHERE name = ? AND until > ?").get(COORDINATOR, now) !== null);
  return held.ok && held.value;
}
