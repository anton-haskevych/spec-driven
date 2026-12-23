import type { Database } from "bun:sqlite";
import { probeProcess } from "../core/pid-file";
import { change } from "../hub/change";
import { giveBack, handOn, holding, take, type Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { isLeftToSend } from "./unsent";

// One process at a time sends a project's changes. Whoever saves one looks here in the same transaction, so a change never
// falls between a sender that just left and one that starts.

export interface SenderStart { project: string; commonDir: string; turn: Lease }

const nameOf = (project: string) => `send ${project}`;
const PROCESS = /^process (\d+)$/;

// Until the new process says who it is.
const STARTING_MS = 20_000;
// Longer than one try takes, with the wait after it.
const TURN_MS = 4 * 60_000;

const hasDied = ({ holder }: { holder: string }) => {
  const pid = PROCESS.exec(holder)?.[1];
  return pid !== undefined && probeProcess(Number(pid)) === "gone";
};

// Undefined: somebody sends already.
export function takeSending(db: Database, project: string, now: number): Lease | undefined {
  const held = holding(db, nameOf(project), now);
  if (held && !hasDied(held)) return undefined;
  if (held) giveBack(db, held);
  return take(db, nameOf(project), "starting", now, STARTING_MS);
}

// For whoever only looks: a sender can have died with changes left.
export function takeSendingWhenLeft(hub: Hub, project: string, now: number): Lease | undefined {
  const taken = change(hub, (db) => ({ ok: true, value: isLeftToSend(db, project) ? takeSending(db, project, now) : undefined, events: "bookkeeping" }));
  return taken.ok ? taken.value : undefined;
}

// False: somebody else sends now, so this process stops.
export function keepsSending(hub: Hub, turn: Lease, pid: number, now: number): boolean {
  const kept = change(hub, (db) => ({ ok: true, value: handOn(db, turn, `process ${pid}`, now, TURN_MS), events: "bookkeeping" }));
  return kept.ok && kept.value;
}

// Refused while something is left to send. What is saved from now on finds nobody and starts the next one.
export function leavesSending(hub: Hub, project: string, turn: Lease): boolean {
  return change(hub, (db) => {
    if (isLeftToSend(db, project)) return { ok: false, reason: "changes are left to send" };
    giveBack(db, turn);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }).ok;
}
