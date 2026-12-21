import { existsSync } from "node:fs";
import { join } from "node:path";
import { capacityLock } from "./capacity-lock";
import type { CrewDeps, RunFileStore } from "./deps";
import { machineFree } from "./machine";
import { machineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { capacityFrom } from "./ordinary-capacity";
import { executionRoom } from "./reservations";
import { unused, waiting, currentOwner } from "./slot-admission";
import type { Clock, Waiter } from "./slot-queue";
import { slotClock, slotStore } from "./slot-store";

interface Check {
  clock?: Clock;
  deps?: CrewDeps;
  withdraw?: { store: RunFileStore; text: string; target?: string };
}

function withdrawn(row: Waiter, check: Check) {
  const request = check.withdraw;
  return request && !row.resume && (!request.target || request.target === row.target)
    && request.store.path === join(row.repository, "spec-board", "crew", row.run)
    && request.store.read() === request.text;
}

export function recheckOffers(directory: string, check: Check = {}) {
  try {
    if (!existsSync(join(directory, "slot-queue.json"))) return;
    const index = machineIndex(directory);
    if (!index) return;
    const rows = slotStore(index, () => false).rows;
    if (!rows.length) return;
    const clock = check.clock ?? slotClock();
    if (!check.deps && !rows.some(row => !index.repositories.includes(row.repository) || !currentOwner(row) || row.offer
      && (clock.boot !== row.offer.boot || row.offer.until <= clock.time))) return;
    const lock = capacityLock(directory);
    if (!lock) return;
    try {
      const current = () => lock.current() && machineIndex(directory)?.revision === index.revision;
      const store = slotStore(index, current);
      const records = participants(index, "ordinary");
      if (!records || !current()) return;
      let free = store.rows.filter(row => row.offer && unused(row, records)).length;
      if (check.deps) {
        const repository = index.repositories[0]!;
        const run = { repository, run: "", generation: "" };
        const capacity = capacityFrom(index, run, check.deps, { workers: 0, babysitters: 0 }, records);
        if (capacity.ok) {
          const workers = records.workers.get(repository)!;
          free = machineFree(executionRoom({ workers, run: capacity.value }, index.machine).machineBusy);
        }
      }
      store.advance(free, row => waiting(row, records) && !withdrawn(row, check), undefined, clock);
      return true;
    } finally { lock.release(); }
  } catch { return false; }
}

// Only a reason to re-evaluate. Admission validates and consumes the turn under the machine lock.
export function capacityTurns(directory: string) {
  const turns = new Map<string, Waiter>();
  const index = machineIndex(directory);
  if (!index) return turns;
  for (const row of slotStore(index, () => false).rows) {
    if (!row.grant || row.resume || !index.repositories.includes(row.repository) || !currentOwner(row)) continue;
    turns.set(row.grant, row);
  }
  return turns;
}
