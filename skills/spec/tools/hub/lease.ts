import type { Database } from "bun:sqlite";

export interface Lease {
  name: string;
  holder: string;
  // Grows with every holder. The clock says who may try, the epoch who may write.
  epoch: number;
}

export const LEASE_LOST = "Another session keeps this project current now.";

// One that ends later than anybody could have asked for was set by a clock that has since gone back.
export function take(db: Database, name: string, holder: string, now: number, ms: number): Lease | undefined {
  const taken = db.query<{ epoch: number }, [string, string, number, number]>(`INSERT INTO leases (name, holder, epoch, until) VALUES (?1, ?2, 1, ?3 + ?4)
    ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, epoch = epoch + 1, until = excluded.until
    WHERE until <= ?3 OR until > ?3 + ?4 RETURNING epoch`).get(name, holder, now, ms);
  return taken ? { name, holder, epoch: taken.epoch } : undefined;
}

export function giveBack(db: Database, { name, epoch }: Lease): void {
  db.run("UPDATE leases SET until = 0 WHERE name = ? AND epoch = ?", [name, epoch]);
}

// True for one that ran out as long as nobody else took it.
export function isHeld(db: Database, { name, epoch }: Lease): boolean {
  return db.query("SELECT 1 FROM leases WHERE name = ? AND epoch = ?").get(name, epoch) !== null;
}
