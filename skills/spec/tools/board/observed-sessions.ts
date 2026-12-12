import { sameSession } from "../runtime/identity";
import type { RuntimeSession } from "../runtime/sessions";
import { sessionLabel } from "../sessions/label";
import { parseLaunchTitle } from "../launch/title";
import { docOf } from "./session-docs";
import type { FocusSession } from "./model";
import type { ObservedBoard } from "./observed";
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
  const doc = docOf(inputs, ref);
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
