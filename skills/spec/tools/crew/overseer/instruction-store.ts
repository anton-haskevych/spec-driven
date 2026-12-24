import type { Database } from "bun:sqlite";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { change, type Edit } from "../../hub/change";
import { read, type Hub } from "../../hub/open";
import type { Instruction } from "../rules/instructions";
import type { Mark } from "../rules/noting";
import { asOverseer } from "../run-notes";

// What a person told a crew, in the hub and nowhere else. No event and no log has their words.

interface Stored { id: string; kind: Instruction["kind"]; spec: string | null; phase: string | null; forWorkers: number | null; words: string; meaning: string; why: string | null;
  replaces: string; saidIn: string; endedAt: number | null; bySession: string; madeAt: number }

export function instructionsOf(hub: Hub, run: string): Result<Instruction[]> {
  return read(hub, (db) => rowsOf(db, run));
}

function rowsOf(db: Database, run: string): Instruction[] {
  return db.query<Stored, [string]>(`SELECT id, kind, spec, phase, for_workers AS forWorkers, words, meaning, why, replaces, said_in AS saidIn, ended_at AS endedAt,
    by_session AS bySession, made_at AS madeAt FROM run_instructions WHERE run = ? ORDER BY rowid`).all(run)
    .map(({ spec, phase, forWorkers, why, replaces, saidIn, endedAt, ...row }) => ({ ...row, replaces: list(replaces), saidIn: list(saidIn),
      ...(spec !== null && { spec }), ...(phase !== null && { phase }), ...(forWorkers && { forWorkers: true as const }), ...(why !== null && { why }), ...(endedAt !== null && { endedAt }) }));
}

function list(text: string): string[] {
  const value = parseJson(text);
  return Array.isArray(value) ? value.filter((each) => typeof each === "string") : [];
}

export interface CrewChat {
  session: string;
  home?: string;
  // The last message there that was dealt with.
  notedThrough?: string;
  // When this chat finished an earlier crew of the same name. What was said before that is not for this one.
  since?: number;
}

// Every chat that ran this crew, the first one first. One that took it back again is one chat.
export function chatsOf(hub: Hub, run: string): Result<CrewChat[]> {
  return read(hub, (db) => db.query<{ session: string; home: string | null; notedThrough: string | null; since: number | null }, [string]>(`SELECT session, home, noted_through AS notedThrough,
      (SELECT max(old.finished_at) FROM runs old JOIN runs own ON own.id = run WHERE old.state = 'finished' AND old.id <> own.id AND old.overseer = session AND old.common_dir = own.common_dir
        AND old.spec IS own.spec AND old.finished_at <= own.started_at) AS since
    FROM run_overseers WHERE run = ? AND n IN (SELECT max(n) FROM run_overseers latest WHERE latest.run = run_overseers.run GROUP BY session) ORDER BY n`).all(run)
    .map(({ session, home, notedThrough, since }) => ({ session, ...(home !== null && { home }), ...(notedThrough !== null && { notedThrough }), ...(since !== null && { since }) })));
}

export type NewInstruction = Pick<Instruction, "kind" | "spec" | "phase" | "forWorkers" | "words" | "meaning" | "why" | "replaces" | "saidIn">;

export interface Noted {
  keep: readonly NewInstruction[];
  end: readonly string[];
  marks: readonly Mark[];
}

// The instructions, what ends and the marks, all or nothing. A note that was saved already finds its own rows again.
export function saveNote(hub: Hub, by: string, run: string, { keep, end, marks }: Noted, now: number): Result<string[]> {
  return change(hub, (db) => asOverseer(db, by, run, (): Edit<string[]> => {
    const known = new Set(rowsOf(db, run).map(({ id }) => id));
    const missing = [...keep.flatMap(({ replaces }) => replaces), ...end].find((id) => !known.has(id));
    if (missing !== undefined) return { ok: false, reason: `this crew has no instruction ${missing}` };
    for (const { session, was, through } of marks) {
      const { changes } = db.run("UPDATE run_overseers SET noted_through = ? WHERE run = ? AND session = ? AND noted_through IS ?", [through, run, session, was ?? null]);
      if (!changes) return { ok: false, reason: "another note was saved meanwhile. Look again with crew overseer" };
    }
    const ids = keep.map((row) => sameRow(db, run, row) ?? addRow(db, { by, run, now }, row));
    for (const id of end) db.run("UPDATE run_instructions SET ended_at = ? WHERE run = ? AND id = ? AND ended_at IS NULL", [now, run, id]);
    return { ok: true, value: ids, events: "bookkeeping" };
  }));
}

const valuesOf = ({ kind, spec, phase, forWorkers, words, meaning, replaces, saidIn }: NewInstruction) =>
  [kind, spec ?? null, phase ?? null, forWorkers ? 1 : null, words, meaning, JSON.stringify(replaces), JSON.stringify(saidIn)];

// A promise can be made a second time in the same words, once the first one was kept.
function sameRow(db: Database, run: string, row: NewInstruction): string | undefined {
  return db.query<{ id: string }, (string | number | null)[]>(`SELECT id FROM run_instructions WHERE run = ? AND kind = ? AND spec IS ? AND phase IS ? AND for_workers IS ? AND words = ? AND meaning = ?
    AND replaces = ? AND said_in = ? AND (ended_at IS NULL OR said_in <> '[]')`).get(run, ...valuesOf(row))?.id;
}

function addRow(db: Database, { by, run, now }: { by: string; run: string; now: number }, row: NewInstruction): string {
  const last = db.query<{ last: number | null }, []>("SELECT max(CAST(substr(id, 2) AS INTEGER)) AS last FROM run_instructions").get()?.last ?? 0;
  const id = `i${last + 1}`;
  db.run(`INSERT INTO run_instructions (id, run, kind, spec, phase, for_workers, words, meaning, replaces, said_in, why, by_session, made_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, run, ...valuesOf(row), row.why ?? null, by, now]);
  return id;
}
