import { sameSession } from "../runtime/identity";
import type { RuntimeSession } from "../runtime/sessions";
import { sessionLabel } from "../sessions/label";
import { parseLaunchTitle } from "../launch/title";
import type { SessionDoc } from "../sessions/session-doc";
import type { FocusSession } from "./model";
import type { ObservedBoard } from "./observed";
import type { PersonClaim, PersonSessionDoc } from "./people";
import type { RuntimeBoardClaim } from "./runtime-claim-inputs";
import type { SessionAttribution } from "./session-attribution";

export function sessionSummary(session: FocusSession, name: string | undefined, spec: string | undefined, mode?: string, held?: string): FocusSession {
  const parsed = name === undefined ? undefined : parseLaunchTitle(name);
  const title = parsed && parsed.spec === spec ? parsed : undefined;
  const sub = title?.sub ?? mode;
  const phase = title?.phase ?? held;
  if (spec === undefined || sub === undefined) return session;
  return { label: session.label, sub, ...(phase ? { phase } : {}), status: session.status, since: session.since };
}

function observedSession({ name, status, changedAt, ref }: RuntimeSession, inputs: ObservedBoard, spec?: string): FocusSession {
  const here = inputs.thisHost.toLowerCase();
  const doc = inputs.sessionDocs.find((candidate) => candidate.host.toLowerCase() === here && sameSession(candidate.ref, ref));
  const phase = inputs.claims.find((held) => held.status !== "remote" && held.claim.spec === spec && sameSession(held.claim.ref, ref))?.claim.phase;
  const cell = { label: sessionLabel(name, ref.id), status, since: changedAt };
  return sessionSummary(cell, name, spec, doc?.spec === spec ? doc?.mode : undefined, phase);
}

export function observedSessions(inputs: ObservedBoard, visible?: ReadonlySet<string>): SessionAttribution<FocusSession> {
  const bySpec = new Map<string, FocusSession[]>();
  const unattributed = inputs.attribution.unattributed.map((session) => observedSession(session, inputs));
  for (const [spec, sessions] of inputs.attribution.bySpec) {
    if (visible && !visible.has(spec)) unattributed.push(...sessions.map((session) => observedSession(session, inputs)));
    else bySpec.set(spec, sessions.map((session) => observedSession(session, inputs, spec)));
  }
  return { bySpec, unattributed };
}

function explains(doc: SessionDoc, held: RuntimeBoardClaim): boolean {
  return held.status === "remote" && doc.host.toLowerCase() === held.holder.host.toLowerCase()
    && doc.who === held.holder.user && sameSession(doc.ref, held.claim.ref);
}

export function observedRemoteWork(inputs: ObservedBoard, spec: string): { claims: PersonClaim[]; sessions: PersonSessionDoc[] } {
  const here = inputs.thisHost.toLowerCase();
  const remote = inputs.claims.filter((held) => held.status === "remote" && held.claim.spec === spec);
  const shown = new Set<RuntimeBoardClaim>();
  const sessions = inputs.sessionDocs.filter((doc) => doc.spec === spec && doc.host.toLowerCase() !== here).map((doc) => {
    const held = remote.find((claim) => explains(doc, claim));
    if (held) shown.add(held);
    return { person: doc.who, mode: doc.mode, host: doc.host, tree: doc.tree, ...(held ? { phase: held.claim.phase } : {}), since: doc.lastWriteAt };
  });
  const claims = remote.flatMap((held) => held.status === "remote" && !shown.has(held)
    ? [{ user: held.holder.user, phase: held.claim.phase, since: held.claim.claimedAt }] : []);
  return { claims, sessions };
}
