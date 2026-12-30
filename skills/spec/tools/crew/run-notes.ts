import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change, type Edit } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import { isSession, type CrewQuestion, type CrewRun } from "./rules/crews";
import { strangerRefusal } from "./rules/takeover";

// What a crew remembers beside its workers: what its last tick saw, what the overseer was told, which plan was read, and
// the questions that are on no board. Whoever reads a note knows its text.
export interface RunNotes {
  seen?: string;
  told?: string;
  plan?: string;
}

export function notesOf(hub: Hub, run: string): Result<RunNotes> {
  return read(hub, (db) => {
    const { seen, told, plan } = db.query<Record<keyof RunNotes, string | null>, [string]>("SELECT seen, told, plan FROM run_notes WHERE run = ?").get(run) ?? {};
    return { ...(seen && { seen }), ...(told && { told }), ...(plan && { plan }) };
  });
}

// Only the overseer's own look counts as seen. One that was replaced meanwhile saves nothing.
export function remember(hub: Hub, by: string, run: string, notes: RunNotes): Result<void> {
  return change(hub, (db) => asOverseer(db, by, run, () => {
    db.run("INSERT INTO run_notes (run) VALUES (?) ON CONFLICT (run) DO NOTHING", [run]);
    db.run("UPDATE run_notes SET seen = coalesce(?, seen), told = coalesce(?, told), plan = coalesce(?, plan) WHERE run = ?",
      [notes.seen ?? null, notes.told ?? null, notes.plan ?? null, run]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
}

// Lines that are said for one time only. Whoever finds one keeps it at once, because its tick can die or be nobody's own.
// They stay until the overseer read them.
export const unsaidIn = (hub: Hub, run: string): Result<string[]> => read(hub, (db) => unsaid(db, run));

export function keepUnsaid(hub: Hub, run: string, line: string): Result<void> {
  return change(hub, (db) => saveUnsaid(db, run, [...new Set([...unsaid(db, run), line])]));
}

// For the crew of this session, in a change that settles more. A session without a crew has nobody to tell.
export function tellCrewOf(db: Database, project: string, session: string, line: string): void {
  const workers = db.query<{ run: string; session: string }, [string]>("SELECT run, session FROM workers WHERE project = ? AND run IS NOT NULL AND session IS NOT NULL ORDER BY made_at DESC").all(project);
  const run = workers.find((worker) => isSession(worker, session))?.run;
  if (run) saveUnsaid(db, run, [...new Set([...unsaid(db, run), line])]);
}

// Only those that were read. Another tick can have found one since.
export const dropUnsaid = (hub: Hub, run: string, said: readonly string[]): Result<void> => change(hub, (db) => saveUnsaid(db, run, unsaid(db, run).filter((line) => !said.includes(line))));

function unsaid(db: Database, run: string): string[] {
  const saved = parseJson(db.query<{ unsaid: string | null }, [string]>("SELECT unsaid FROM run_notes WHERE run = ?").get(run)?.unsaid ?? "[]");
  return Array.isArray(saved) ? saved.filter((line) => typeof line === "string") : [];
}

function saveUnsaid(db: Database, run: string, lines: readonly string[]): Edit<void> {
  db.run("INSERT INTO run_notes (run, unsaid) VALUES (?, ?) ON CONFLICT (run) DO UPDATE SET unsaid = excluded.unsaid", [run, lines.length ? JSON.stringify(lines) : null]);
  return { ok: true, value: undefined, events: "bookkeeping" };
}

export function questionsOf(hub: Hub, run: string): Result<CrewQuestion[]> {
  return read(hub, (db) => db.query<{ number: number; spec: string | null; phase: string | null; text: string; askedAt: number; answer: string | null; answeredAt: number | null }, [string]>(
    "SELECT number, spec, phase, text, asked_at AS askedAt, answer, answered_at AS answeredAt FROM crew_questions WHERE run = ? ORDER BY number").all(run)
    .map(({ spec, phase, answer, answeredAt, ...row }) => ({ ...row, ...(spec && { spec }), ...(phase && { phase }), ...(answer && { answer }), ...(answeredAt && { answeredAt }) })));
}

// The same question again is the one that is open, so whoever died after asking can ask again.
export function ask(hub: Hub, by: string, run: string, { spec, phase, text }: Pick<CrewQuestion, "spec" | "phase" | "text">, now: number): Result<number> {
  return change(hub, (db) => asOverseer(db, by, run, ({ project }) => {
    const open = db.query<{ number: number }, [string, string | null, string | null, string]>("SELECT number FROM crew_questions WHERE run = ? AND spec IS ? AND phase IS ? AND text = ? AND answer IS NULL").get(run, spec ?? null, phase ?? null, text);
    if (open) return { ok: true, value: open.number, events: "bookkeeping" };
    const number = (db.query<{ last: number | null }, [string]>("SELECT max(number) AS last FROM crew_questions WHERE run = ?").get(run)?.last ?? 0) + 1;
    db.run("INSERT INTO crew_questions (run, number, spec, phase, text, asked_at) VALUES (?, ?, ?, ?, ?, ?)", [run, number, spec ?? null, phase ?? null, text, now]);
    return { ok: true, value: number, events: [{ ...about(project, spec, phase), kind: "question-asked", text }] };
  }));
}

// As they stood in the old run notes. What the hub has already stays.
export function importQuestions(db: Database, questions: readonly ({ run: string } & CrewQuestion)[]): void {
  for (const { run, number, spec, phase, text, askedAt, answer, answeredAt } of questions)
    db.run("INSERT INTO crew_questions (run, number, spec, phase, text, asked_at, answer, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run, number) DO NOTHING",
      [run, number, spec ?? null, phase ?? null, text, askedAt, answer ?? null, answeredAt ?? null]);
}

// What its overseer heard before this crew was in the hub.
export function importTold(db: Database, run: string, told: string): void {
  db.run("INSERT INTO run_notes (run, told) VALUES (?, ?) ON CONFLICT (run) DO NOTHING", [run, told]);
}

// Its worker is gone, so no answer could reach it, and an open question holds its phase.
export function closeQuestion(hub: Hub, run: string, number: number, now: number): Result<{ text: string; answer: string } | null> {
  return change(hub, (db) => {
    db.run("UPDATE crew_questions SET answer = ?, answered_at = ? WHERE run = ? AND number = ? AND answer IS NULL", [NOBODY_ASKS, now, run, number]);
    const value = db.query<{ text: string; answer: string }, [string, number]>("SELECT text, answer FROM crew_questions WHERE run = ? AND number = ?").get(run, number);
    return { ok: true, value, events: "bookkeeping" };
  });
}

export const NOBODY_ASKS = "closed, because the worker that asked has left";

export function answer(hub: Hub, by: string, run: string, number: number, words: string, now: number): Result<void> {
  return change(hub, (db) => asOverseer(db, by, run, ({ project }) => {
    const open = db.query<{ spec: string | null; phase: string | null }, [string, number]>("SELECT spec, phase FROM crew_questions WHERE run = ? AND number = ? AND answer IS NULL").get(run, number);
    if (!open) return { ok: false, reason: `question ${number} is not open` };
    db.run("UPDATE crew_questions SET answer = ?, answered_at = ? WHERE run = ? AND number = ?", [words, now, run, number]);
    return { ok: true, value: undefined, events: [{ ...about(project, open.spec, open.phase), kind: "question-answered", text: words }] };
  }));
}

const about = (project: string, spec?: string | null, phase?: string | null): Pick<NewEvent, "project" | "spec" | "phase"> =>
  ({ project, ...(spec && { spec }), ...(phase && { phase }) });

// For whatever only the overseer of a crew may save.
export function asOverseer<T>(db: Database, by: string, id: string, edit: (run: Pick<CrewRun, "project">) => Edit<T>): Edit<T> {
  const run = db.query<Pick<CrewRun, "project" | "state"> & { overseer: string | null }, [string]>("SELECT project, state, overseer FROM runs WHERE id = ?").get(id);
  const refused = strangerRefusal(run ? { state: run.state, ...(run.overseer !== null && { overseer: run.overseer }) } : undefined, by);
  return refused || !run ? { ok: false, reason: refused ?? "" } : edit(run);
}
