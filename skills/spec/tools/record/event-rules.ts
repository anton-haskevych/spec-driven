import type { NewEvent } from "../hub/event-kinds";

// One change of the record, as its commit says it.
export interface RecordCommit {
  person: string;
  subject: string;
  paths: readonly string[];
  bySession?: string;
  // Of a change that was saved on a computer first.
  marker?: string;
}

export const withMarker = (message: string, marker: string) => `${message}

Spec-Change: ${marker}`;

export const UPKEEP_SUBJECT = "record: moved file plans to the board";

const PHASE = /^specs\/[^/]+\/phases\/([^/]+)\.json$/;
const SESSION = /^sessions\//;

// One event for each phase the change touches, and one for a spec it touches elsewhere, so whoever follows them finds who it
// was. A change that only says which session wrote last has its own kind, because it is no news to anyone.
export function recordEvents(project: string, { person, subject, paths, bySession }: RecordCommit): NewEvent[] {
  const about = { project, person, text: subject.replace(/^record: /, ""), ...(bySession && { bySession }) };
  if (paths.length > 0 && paths.every((path) => SESSION.test(path))) return [{ ...about, kind: "session-seen" }];
  const specs = new Set(paths.flatMap((path) => (path.startsWith("specs/") ? path.split("/")[1] ?? [] : [])));
  if (specs.size === 0) return [{ ...about, kind: "board-changed" }];
  return [...specs].flatMap((spec): NewEvent[] => {
    const phases = paths.filter((path) => path.startsWith(`specs/${spec}/`)).flatMap((path) => PHASE.exec(path)?.[1] ?? []);
    const event = { ...about, kind: "board-changed" as const, spec };
    const ordinary = phases.length ? phases.map((phase) => ({ ...event, phase })) : [event];
    if (subject !== UPKEEP_SUBJECT || !paths.includes("specs/" + spec + "/spec.json")) return ordinary;
    return [...ordinary, { ...event, kind: "plan-moved" }];
  });
}

// A change on its way. It can still be planned again or dropped, so nobody takes it for news about the board.
export function savedEvents(project: string, change: RecordCommit): NewEvent[] {
  return recordEvents(project, change).map((event) => ({ ...event, kind: "change-saved" }));
}
