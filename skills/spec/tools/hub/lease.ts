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

// Whoever asks last has it, for as long as they say. For a note that runs out by itself.
export function keep(db: Database, name: string, holder: string, now: number, ms: number): void {
  db.run("INSERT INTO leases (name, holder, epoch, until) VALUES (?1, ?2, 1, ?3) ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, epoch = epoch + 1, until = excluded.until", [name, holder, now + ms]);
}

// From whoever took it to the process that works under it. The epoch stays.
export function handOn(db: Database, { name, epoch }: Lease, holder: string, now: number, ms: number): boolean {
  return db.run("UPDATE leases SET holder = ?, until = ? WHERE name = ? AND epoch = ? AND until > 0", [holder, now + ms, name, epoch]).changes > 0;
}

// Who has it now.
export function holding(db: Database, name: string, now: number): Lease | undefined {
  return db.query<Lease, [string, number]>("SELECT name, holder, epoch FROM leases WHERE name = ? AND until > ?").get(name, now) ?? undefined;
}

// Also for one that ran out, as long as nobody took it or gave it back.
export function renew(db: Database, { name, epoch }: Lease, now: number, ms: number): boolean {
  return db.run("UPDATE leases SET until = ? WHERE name = ? AND epoch = ? AND until > 0", [now + ms, name, epoch]).changes > 0;
}

export function giveBack(db: Database, { name, epoch }: Lease): void {
  db.run("UPDATE leases SET until = 0 WHERE name = ? AND epoch = ?", [name, epoch]);
}

// True for one that ran out as long as nobody else took it.
export function isHeld(db: Database, { name, epoch }: Lease): boolean {
  return db.query("SELECT 1 FROM leases WHERE name = ? AND epoch = ?").get(name, epoch) !== null;
}
