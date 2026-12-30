import type { Database } from "bun:sqlite";
import { processGone, processHolder } from "../core/pid-file";
import { change } from "../hub/change";
import { giveBack, handOn, holding, take, type Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { isLeftToSend } from "./unsent";
import { attemptsIn } from "../claims/claim-attempts";
import { isClaimUnsent } from "../claims/unsent-claims";
import { isClosing } from "../sessions/closings";
import { isWorkAsked } from "../sessions/phase-folders";

// One process at a time sends a project's changes. Whoever saves one looks here in the same transaction, so a change never
// falls between a sender that just left and one that starts.

// Without a turn it waits until nobody else sends (sync/wait-for-turn.ts).
export interface SenderStart { project: string; commonDir: string; turn?: Lease }

const nameOf = (project: string) => `send ${project}`;

// Until the new process says who it is.
const STARTING_MS = 20_000;
// Longer than one try takes, with the wait after it.
const TURN_MS = 4 * 60_000;

// Undefined: somebody sends already.
export function takeSending(db: Database, project: string, now: number): Lease | undefined {
  const held = holding(db, nameOf(project), now);
  if (held && !processGone(held.holder)) return undefined;
  if (held) giveBack(db, held);
  return take(db, nameOf(project), "starting", now, STARTING_MS);
}

// Changes and claims to send, claims whose push got no answer, work that is only in a folder, or what a closed session gives back.
export const isSomethingLeft = (db: Database, project: string, now: number): boolean =>
  isLeftToSend(db, project) || isWorkAsked(db, project) || isClosing(db, project) || isClaimUnsent(db, project) || attemptsIn(db, project, now).some(({ isLeft }) => isLeft);

// Every project with something left, for whoever stops the senders of older versions. Those end now, and nobody else may come.
export function leftToSend(db: Database, now: number): { project: string; commonDirs: string[] }[] {
  const clones = db.query<{ project: string; commonDir: string }, []>("SELECT project, common_dir AS commonDir FROM clones ORDER BY project, common_dir").all();
  return [...Map.groupBy(clones, ({ project }) => project)].filter(([project]) => isSomethingLeft(db, project, now))
    .map(([project, all]) => ({ project, commonDirs: all.map(({ commonDir }) => commonDir) }));
}

// For whoever only looks: a sender can have died with changes left.
export function takeSendingWhenLeft(hub: Hub, project: string, now: number): Lease | undefined {
  const taken = change(hub, (db) => ({ ok: true, value: isSomethingLeft(db, project, now) ? takeSending(db, project, now) : undefined, events: "bookkeeping" }));
  return taken.ok ? taken.value : undefined;
}

// False: somebody else sends now, so this process stops.
export function keepsSending(hub: Hub, turn: Lease, pid: number, now: number): boolean {
  const kept = change(hub, (db) => ({ ok: true, value: handOn(db, turn, processHolder(pid), now, TURN_MS), events: "bookkeeping" }));
  return kept.ok && kept.value;
}

// Refused while something is left to send. What is saved from now on finds nobody and starts the next one.
export function leavesSending(hub: Hub, project: string, turn: Lease, now: number): boolean {
  return change(hub, (db) => {
    if (isSomethingLeft(db, project, now)) return { ok: false, reason: "changes are left to send" };
    giveBack(db, turn);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }).ok;
}
