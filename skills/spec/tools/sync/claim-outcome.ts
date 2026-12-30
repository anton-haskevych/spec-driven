import type { Database } from "bun:sqlite";
import { remoteHolderName } from "../claims/holder";
import { dropConfirmed, putConfirmed, releasedEvent, type ReadClaim } from "../claims/claim-store";
import { encodeRemotePayload, type RemoteClaim } from "../claims/remote-payload";
import { dropUnsent, type UnsentClaim } from "../claims/unsent-claims";
import type { Result } from "../core/result";
import { tellCrewOf } from "../crew/run-notes";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import type { Hub } from "../hub/open";
import { closeSentClaim } from "../sessions/closings";
import { leavePhaseIn } from "../sessions/listeners";
import { askForFolder, leaveFolderIn, workHereIn } from "../sessions/phase-folders";

// What becomes of a claim that was taken here, once origin decided. Each is one change, with everybody who hears of it.
// `since`: the newest event before origin was asked. False: something about the phase happened meanwhile, so origin is asked again.

export const readClaim = (claim: RemoteClaim): ReadClaim => ({ ...claim, body: encodeRemotePayload(claim.claim, claim.holder) });

export function keepClaim(hub: Hub, unsent: UnsentClaim, there: ReadClaim, since: number, now: number): Result<boolean> {
  return settle(hub, unsent, (db) => {
    const event = putConfirmed(db, unsent.project, there, since);
    if (!event) return undefined;
    noteFolder(db, unsent, now);
    closeSentClaim(db, unsent, now);
    return [event];
  });
}

// Somebody on another computer was first. The session hears that from the news about who has its phase.
export function loseClaim(hub: Hub, unsent: UnsentClaim, winner: RemoteClaim, since: number, now: number): Result<boolean> {
  const { spec, phase } = unsent.claim;
  return settle(hub, unsent, (db) => {
    const event = putConfirmed(db, unsent.project, readClaim(winner), since);
    if (!event) return undefined;
    noteFolder(db, unsent, now);
    tellCrew(db, unsent, `${remoteHolderName(winner)} took it on another computer first and has it now. The worker here is told to stop. Its commits and edits are kept and copied to origin. Ask ${winner.holder.user} before anybody goes on with it here.`, `${spec} ${phase}`);
    return [event];
  });
}

// A release was asked for before the claim arrived, and origin doesn't have the claim any more.
export function withdrawClaim(hub: Hub, unsent: UnsentClaim, reason: string, now: number): Result<boolean> {
  const { project, claim: { spec, phase, sessionId, workspace, claimedAt }, holder } = unsent, at = { project, spec, phase };
  return settle(hub, unsent, (db) => {
    // Whoever had it before lost it with this take.
    dropConfirmed(db, project, at);
    noteFolder(db, unsent, now);
    leavePhaseIn(db, sessionId, spec, phase);
    tellCrew(db, unsent, `its claim was taken back: ${reason}. The worker is told to stop.`, `${spec} ${phase}`);
    return [
      releasedEvent({ ...at, session: sessionId, person: holder.user, machine: holder.host, cwd: workspace, takenAt: claimedAt }),
      ...(unsent.givenBack ? [] : [{ ...at, kind: "claim-lost", toSession: sessionId, text: `Your claim on phase ${phase} of ${spec} was taken back: ${reason}. Stop and hand off. What is in your folder stays there and is copied to origin.` } satisfies NewEvent]),
    ];
  });
}

function settle(hub: Hub, unsent: UnsentClaim, work: (db: Database) => NewEvent[] | undefined): Result<boolean> {
  return change<boolean>(hub, (db) => {
    const nothing = { ok: true, value: false, events: "bookkeeping" } as const;
    if (!dropUnsent(db, unsent)) return nothing;
    const events = work(db);
    return events ? { ok: true, value: true, events } : { ok: false, reason: MOVED };
  });
}

export const MOVED = "something about the phase changed meanwhile";

// Now other versions may know that the session worked here. Also of a phase it lost: that is how its ticks and commits stop.
function noteFolder(db: Database, { project, claim, holder, givenBack }: UnsentClaim, now: number): void {
  const at = { project, spec: claim.spec, phase: claim.phase, session: claim.sessionId };
  workHereIn(db, { ...at, person: holder.user, host: holder.host, folder: claim.workspace });
  askForFolder(db, { ...at, folder: claim.workspace }, now);
  if (givenBack) leaveFolderIn(db, at, now);
}

function tellCrew(db: Database, { project, claim, givenBack }: UnsentClaim, what: string, at: string): void {
  if (!givenBack) tellCrewOf(db, project, claim.sessionId, `${at} · ${what}`);
}
