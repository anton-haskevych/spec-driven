import type { SessionEvidence } from "../board/session-evidence";
import { appName } from "../runtime/identity";
import type { PageSession } from "./model";

const SILENT_MS = 30 * 60_000;

export function pageSessions(evidence: SessionEvidence[], now: Date, me?: string): PageSession[] {
  return evidence.map(({ ref, observed, held, doc, spec, phase, host, person, mode, tree }): PageSession => {
    const ahead = doc?.ahead ?? 0, edited = doc?.edited ?? 0;
    const unsaved = ahead + edited > 0 ? { ahead, edited } : undefined;
    const silent = unsaved && doc && now.getTime() - Date.parse(doc.lastWriteAt) >= SILENT_MS;
    const activity = observed?.status ?? (doc ? "reported" : "claimed");
    return {
      person: person ?? me ?? "me", host, tree, app: appName(ref), spec, phase, mode, activity,
      since: observed?.changedAt ?? doc?.lastWriteAt ?? held!.claim.claimedAt,
      lastWriteAt: doc?.lastWriteAt,
      state: activity === "busy" ? "writing" : silent ? "silent" : "quiet",
      ...(unsaved && { unsaved }),
    };
  }).sort((a, b) => Number(b.state === "writing") - Number(a.state === "writing") || Date.parse(b.since) - Date.parse(a.since));
}
