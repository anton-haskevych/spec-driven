import { realpathSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import type { Result } from "../core/result";
import { machineFree } from "./machine";
import type { MachineIndex } from "./machine-index";
import type { participants } from "./machine-participants";
import { handleOf, reservationOf, targetKey } from "./reservations-document";
import { activeGrant, pauseIdentity, storedGrant, witnessed } from "./run-authority";
import { parseRunFile } from "./run-state";
import { sameRun, type Waiter, type Demand } from "./slot-queue";
import { slotStore } from "./slot-store";
import type { WorkerReservation } from "./worker-ownership";
import { observedMessage } from "./worker-followup";

type Records = NonNullable<ReturnType<typeof participants>>;
type Run = Pick<WorkerReservation, "repository" | "run" | "generation">;
type Room = { machineBusy: number; slots: number };

export const machineFull = { ok: false, reason: "machine capacity reached" } as const;
export const crewFull = { ok: false, reason: "crew capacity reached" } as const;

function owner({ repository, run }: Run) {
  if (!/^run(-[^/]+)?\.md$/.test(run)) return;
  const text = readIfPresent(join(repository, "spec-board", "crew", run));
  if (!text) return;
  const state = parseRunFile(text);
  if (state.state !== "running" || state.handedOff || !state.runner || !state.overseer) return;
  const controller = pauseIdentity(text);
  if (readIfPresent(join(repository, "spec-board", "pause-" + run)) === controller) return;
  const grant = storedGrant(text);
  if (grant && activeGrant(text, grant.binding)) {
    const path = join(repository, "spec-board", "crew", run);
    const { checkout } = grant.binding;
    try {
      if (grant.binding.repository === repository && witnessed(path, text) && realpathSync.native(checkout) === checkout)
        return { controller, grant: grant.id, generation: grant.binding.generation };
    } catch { /* The foreground caller still has its own authority checks. */ }
  }
  return { controller };
}

export function currentOwner(row: Waiter) {
  const current = owner(row);
  return current?.controller === row.controller && current.grant === row.grant
    && (!current.generation || current.generation === row.generation);
}

export function waiting(row: Waiter, records: Records) {
  return unused(row, records) && currentOwner(row);
}

export function unused(row: Waiter, records: Records) {
  const workers = records.workers.get(row.repository);
  if (!workers) return false;
  const match = workers.find(w => targetKey(reservationOf(w).target) === row.target);
  if (!row.resume) return !match && !workers.some(w => reservationOf(w).launchKey === row.key);
  const worker = match && handleOf(match);
  if (worker?.reservation.launchKey !== row.resume) return false;
  const receipt = observedMessage(worker.reservation);
  return receipt !== null && receipt !== "observed " + row.key;
}

export function slotAdmission(index: MachineIndex, records: Records, current: () => boolean) {
  const store = slotStore(index, current);
  function enter(run: Run, target: WorkerReservation["target"], room: Room, resume?: { launchKey: string; key: string }): Result<string> {
    const key = resume?.key ?? crypto.randomUUID();
    const identity = owner(run);
    if (!identity && /^run(-[^/]+)?\.md$/.test(run.run)) return { ok: false, reason: "Crew run unavailable" };
    const free = machineFree(room.machineBusy);
    if (!identity && !store.rows.length) {
      if (!room.slots) return crewFull;
      return free ? { ok: true, value: key } : machineFull;
    }
    const { repository, generation } = run;
    const demand: Demand | undefined = identity && room.slots ? {
      repository, run: run.run, generation, controller: identity.controller, grant: identity.grant, target: targetKey(target), key, resume: resume?.launchKey,
    } : undefined;
    store.advance(free, row => waiting(row, records) && (row.repository !== repository || row.run !== run.run
      || (!!demand && row.generation === generation)), demand);
    if (!room.slots) return crewFull;
    const offers = store.rows.filter(r => r.offer);
    const own = demand && offers.find(r => sameRun(r, demand));
    if (own && free) return { ok: true, value: own.key };
    if (!demand && free > offers.length) return { ok: true, value: key };
    return machineFull;
  }
  return { enter, consume(key: string) {
    if (store.rows.some(row => row.key === key)) store.consume(key);
  } };
}
