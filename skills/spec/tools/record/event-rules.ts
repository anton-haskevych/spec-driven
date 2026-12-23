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

const PHASE = /^specs\/[^/]+\/phases\/([^/]+)\.json$/;
const SESSION = /^sessions\//;

// One event per spec the change touches, so whoever follows that spec finds it. A change that only says which session
// wrote last has its own kind, because it is no news to anyone.
export function recordEvents(project: string, { person, subject, paths, bySession }: RecordCommit): NewEvent[] {
  const about = { project, person, text: subject.replace(/^record: /, ""), ...(bySession && { bySession }) };
  if (paths.length > 0 && paths.every((path) => SESSION.test(path))) return [{ ...about, kind: "session-seen" }];
  const specs = new Set(paths.flatMap((path) => (path.startsWith("specs/") ? path.split("/")[1] ?? [] : [])));
  if (specs.size === 0) return [{ ...about, kind: "board-changed" }];
  return [...specs].map((spec) => ({ ...about, kind: "board-changed", spec, ...phaseOf(paths.filter((path) => path.startsWith(`specs/${spec}/`))) }));
}

function phaseOf(paths: readonly string[]): { phase?: string } {
  const phases = paths.flatMap((path) => PHASE.exec(path)?.[1] ?? []);
  const [phase] = phases;
  return phases.length === 1 && phase !== undefined ? { phase } : {};
}
