import { ago } from "../board/cells";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { hostname } from "node:os";
import { recordViewOf, type RecordRead } from "../record/read";
import type { RecordView } from "../record/view";
import { sessionLabel } from "./label";
import { SESSIONS_FOLDER, readSessionDoc, sameHost, sessionDocPath, type SessionDoc } from "./session-doc";

// A session that wrote less than this long ago is on the spec; older ones are history nobody cleaned up.
export const SESSION_LISTED_HOURS = 24;
// Documents older than this are history the board never shows, however much unsaved work they claim.
export const SESSION_KEPT_DAYS = 7;
const HOUR_MS = 60 * 60_000;
const PLAN_CHANGERS = new Set(["review", "prep", "create"]);

// Every session document that reads, the latest write first.
export function readSessions(view: RecordView): SessionDoc[] {
  const docs = view.paths().flatMap((path) => {
    if (!path.startsWith(SESSIONS_FOLDER)) return [];
    const doc = readSessionDoc(view.doc(path)).doc;
    return doc && sessionDocPath(doc.ref) === path ? [doc] : [];
  });
  return docs.toSorted((a, b) => Date.parse(b.lastWriteAt) - Date.parse(a.lastWriteAt));
}

export function sessionsOnSpec(view: RecordView, spec: string, own: { ref: SessionRef; host: string } | undefined, now: Date): SessionDoc[] {
  return readSessions(view).filter((doc) => doc.spec === spec && !(own && sameHost(doc.host, own.host) && sameSession(doc.ref, own.ref)) && isRecent(doc, now));
}

// Remote records are evidence about their own machine, never about a local source of the same name.
export function registeredSources(record: RecordRead, now: Date) {
  const view = recordViewOf(record);
  const host = hostname();
  return view ? readSessions(view).filter((doc) => sameHost(doc.host, host) && isRecent(doc, now)).map((doc) => doc.ref.source) : [];
}

export function isRecent(doc: SessionDoc, now: Date): boolean {
  return now.getTime() - Date.parse(doc.lastWriteAt) < SESSION_LISTED_HOURS * HOUR_MS;
}

export function sessionLine(doc: SessionDoc, now: Date, planVersion: number | undefined): string {
  const where = `${doc.who} on ${doc.host} (tree ${doc.tree})`;
  const head = `Session: ${doc.mode} by ${where}, last wrote ${ago(new Date(doc.lastWriteAt), now)} ago`;
  const { source, id } = doc.ref;
  const origin = source.runtime === "codex" ? ` · ${source.runtime}/${source.key} · ${sessionLabel(undefined, id)}` : "";
  const behind = doc.planVersion !== undefined && planVersion !== undefined && doc.planVersion < planVersion ? ` · on plan v${doc.planVersion}, the plan is v${planVersion}` : "";
  const changes = PLAN_CHANGERS.has(doc.mode) ? ` — a ${doc.mode} can change this spec's plan` : "";
  return `${head}${origin}${behind}${changes}`;
}
