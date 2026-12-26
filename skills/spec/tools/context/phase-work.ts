import type { Claim } from "../claims/claim";
import { decodeClaimRecord } from "../claims/document";
import type { Holder } from "../claims/holder";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import { cloudLaunch } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, sameActor, readSessionDoc, sessionDocPath, type SessionActor } from "../sessions/session-doc";

export interface PhaseAction {
  actor?: SessionActor;
  at: string;
  what: "a tick" | "a note";
}

export function actionsOf({ handoff, tasks }: PhaseDoc): PhaseAction[] {
  const actions: PhaseAction[] = [];
  if (handoff) actions.push({ at: handoff.at, actor: handoff.actor, what: "a note" });
  for (const task of tasks) {
    if (task.done && task.doneAt) actions.push({ at: task.doneAt, actor: task.doneBySession, what: "a tick" });
  }
  return actions.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function holderActor(claim: Claim, holder: Holder): SessionActor | undefined {
  if (cloudLaunch(claim.sessionId) !== undefined) return undefined;
  const decoded = decodeClaimRecord(claim, CLAUDE_CODE_SOURCE);
  return decoded.ok ? { ref: decoded.value.claim.ref, host: holder.host } : undefined;
}

export function registeredWriter({ record }: PlanSource, spec: string, actor: SessionActor, person?: string) {
  const view = recordViewOf(record);
  const session = view && readSessionDoc(view.doc(sessionDocPath(actor.ref))).doc;
  return session && session.spec === spec && sameActor(session, actor) && (person === undefined || person === session.who) ? session : undefined;
}
