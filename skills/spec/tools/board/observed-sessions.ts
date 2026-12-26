import { sameHost } from "../sessions/session-doc";
import { sessionLabel } from "../sessions/label";
import { parseLaunchTitle } from "../launch/title";
import { appName } from "../runtime/identity";
import type { SessionEvidence } from "./session-evidence";
import type { FocusSession } from "./model";
import type { ObservedBoard } from "./observed";
import type { SessionAttribution } from "./session-attribution";

export function sessionSummary(session: FocusSession, name: string | undefined, spec: string | undefined, mode?: string, held?: string): FocusSession {
  const parsed = name === undefined ? undefined : parseLaunchTitle(name);
  const title = parsed && parsed.spec === spec ? parsed : undefined;
  const sub = title?.sub ?? mode;
  const phase = held ?? title?.phase;
  if (spec === undefined || sub === undefined) return session;
  return { label: session.label, sub, ...(phase ? { phase } : {}), status: session.status, since: session.since };
}

export function evidenceCell(e: SessionEvidence): FocusSession {
  const { observed, doc, held, host, person, phase, spec, mode } = e;
  const name = observed?.name ?? doc?.title;
  const label = held && (!name || parseLaunchTitle(name)) ? [spec, mode, phase].join(" ") : sessionLabel(name, e.ref.id);
  return {
    label, host, person, app: appName(e.ref), sub: mode, ...(phase && { phase }),
    status: observed?.status ?? "unknown", since: observed?.changedAt ?? doc?.lastWriteAt ?? held!.claim.claimedAt,
    ...(!observed && doc && { reported: true }),
  };
}

export function observedSessions(inputs: ObservedBoard, visible?: ReadonlySet<string>): SessionAttribution<FocusSession> {
  const bySpec = new Map<string, FocusSession[]>(), unattributed: FocusSession[] = [];
  for (const e of inputs.evidence) {
    const { spec } = e;
    const remote = e.held?.status === "remote" || !sameHost(e.host, inputs.thisHost);
    if (remote && (!visible || (spec && visible.has(spec)))) continue;
    const cell = evidenceCell(e);
    if (!spec || (visible && !visible.has(spec))) {
      unattributed.push({ ...cell, label: [spec, e.mode, e.phase].filter(Boolean).join(" ") || cell.label });
    } else bySpec.set(spec, [...bySpec.get(spec) ?? [], cell]);
  }
  return { bySpec, unattributed };
}
