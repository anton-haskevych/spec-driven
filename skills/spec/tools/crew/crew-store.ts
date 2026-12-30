import { waitingForDocuments } from "../hub/document-tables";
import type { Database, SQLQueryBindings } from "bun:sqlite";
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { RELEASE_MS, releaseOf, type ClaimRow } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import type { Result } from "../core/result";
import { parseJson } from "../core/json";
import { validRefill } from "./rules/refill";
import { DESTINATION_WRITER, REFILL_WRITER, writeMeta } from "../hub/schema";
import { change, stopsOlder } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { take, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { CrewStore } from "./actions/worker-row";
import { cloudRun } from "./rules/cloud-run";
import { isSession, nameOf, occupies, type Crews, type CrewRun, type Waiting, type Worker } from "./rules/crews";
import type { Rotation } from "./rules/rotation";
import type { SlotQueue } from "./rules/slot-queue";

// The crews of this computer in the hub. It reads, lets a rule decide and saves the difference. It decides nothing itself.

const RUN: Record<keyof CrewRun, string> = {
  id: "id", project: "project", commonDir: "common_dir", spec: "spec", overseer: "overseer", home: "home", runner: "runner", state: "state",
  workers: "workers", babysitters: "babysitters", cloudWorkers: "cloud_workers", cloudRefill: "cloud_refill", startedAt: "started_at", finishedAt: "finished_at",
};

const WORKER: Record<keyof Worker, string> = {
  id: "id", project: "project", run: "run", host: "host", kind: "kind", spec: "spec", target: "target", title: "title", madeAt: "made_at",
  state: "state", slot: "slot", cwd: "cwd", branch: "branch", launch: "launch", sender: "sender", sentAt: "sent_at", thread: "thread",
  digest: "digest", session: "session", turn: "turn", enteredAt: "entered_at", claimedAt: "claimed_at", message: "message",
  shutdown: "shutdown", leftAt: "left_at", leftWhy: "left_why", closing: "closing", astray: "astray", cloud: "cloud", moveToCloud: "move_to_cloud", knownInstructions: "known_instructions",
};

const ROTATION: Record<keyof Rotation, string> = {
  id: "id", run: "run", n: "n", byOverseer: "by_overseer", title: "title", stage: "stage", sender: "sender", start: "start", session: "session", why: "why", madeAt: "made_at",
};

const KEPT_AS_TEXT = new Set(["launch", "message", "closing", "cloud", "moveToCloud", "knownInstructions", "start"]);

export function crewStore(hub: Hub, now: () => number = Date.now): CrewStore {
  return {
    read() {
      const seen = read(hub, (db) => readCrews(db, now()));
      if (!seen.ok) throw Error(seen.reason);
      return seen.value;
    },
    change(edit) {
      return change(hub, (db) => {
        const before = readCrews(db, now());
        const after = edit(before);
        return after.ok ? { ok: true, value: after.value, events: saveCrews(db, before, after.value) } : after;
      });
    },
  };
}

// Says that the claim of an ended session is about to go. Its worker can't come back meanwhile, and nothing is said when
// it has already: both are decided in the same change, whoever is first. Nobody can hold this for good.
export function holdForRelease(hub: Hub, claim: ClaimRow, by: string, now: number): Result<Lease> {
  return change(hub, (db) => {
    const { workers } = readCrews(db, now);
    if (workers.some((worker) => occupies(worker) && isSession(worker, claim.session))) return { ok: false, reason: "its worker has its place again" };
    if (waitingForDocuments(db, claim.project, claim.spec) || db.query("SELECT 1 FROM closings WHERE project=? AND session=? AND spec=? AND phase=?")
      .get(claim.project, claim.session, claim.spec, claim.phase)) return { ok: false, reason: "waiting for saved work" };
    const lease = take(db, releaseOf(claim), by, now, RELEASE_MS);
    return lease ? { ok: true, value: lease, events: "bookkeeping" } : { ok: false, reason: "somebody releases it already" };
  });
}

type Rows = Pick<Crews, "runs" | "workers" | "rotations">;
const lastRows = new WeakMap<Database, { version: string; rows: Rows }>();

// A tick asks for them fifty times and a crew that waits every second, and a computer keeps every worker it ever had. SQLite
// counts what others committed and what this connection changed, so rows of an older count are never used. In a change nothing
// is remembered, because one that is undone keeps its count.
function readRows(db: Database): Rows {
  const { others, own, onlyReads } = db.query<{ others: number; own: number; onlyReads: number }, []>(
    "SELECT data_version AS others, total_changes() AS own, query_only AS onlyReads FROM pragma_data_version, pragma_query_only").get()!;
  const version = `${others} ${own}`, last = lastRows.get(db);
  if (onlyReads && last?.version === version) return last.rows;
  const rows = {
    // The order says who was on a phase last.
    workers: db.query<Worker, []>(`SELECT ${columns(WORKER)} FROM workers ORDER BY made_at, rowid`).all().map(asRow),
    runs: db.query<CrewRun, []>(`SELECT ${columns(RUN)} FROM runs ORDER BY started_at, rowid`).all().map(asRow),
    rotations: db.query<Rotation, []>(`SELECT ${columns(ROTATION)} FROM rotations ORDER BY made_at, rowid`).all().map(asRow),
  };
  if (onlyReads) lastRows.set(db, { version, rows });
  return rows;
}

export function readCrews(db: Database, now: number): Crews {
  const leases = new Set(db.query<{ name: string }, [number]>("SELECT name FROM leases WHERE until > ? AND name LIKE 'release %'").all(now).map(({ name }) => name));
  const held = claimsIn(db).map((claim) => leases.has(releaseOf(claim)) ? { ...claim, releasing: true as const } : claim);
  return { ...readRows(db), claims: held, queue: readQueue(db) };
}

export function cloudProviders(db: Database, project: string) {
  const providers = new Map<string, Worker["host"]>();
  type Bound = Pick<Worker, "host" | "spec" | "target" | "state"> & { session: string; branch: string };
  const rows = db.query<Bound, [string]>(`SELECT host, spec, target, state, session, json_extract(cloud, '$.branch') AS branch
    FROM workers WHERE project = ? AND session IS NOT NULL AND cloud IS NOT NULL AND json_valid(cloud)`).all(project);
  for (const w of rows) {
    if (occupies(w) && cloudRun(w, w.session)?.branch === w.branch) providers.set(w.branch, w.host);
  }
  return providers;
}

export const cloudBranches = (hub: Hub, project: string): Result<string[]> => read(hub, (db) => readCrews(db, 0).workers
  .flatMap((worker) => worker.project === project && worker.cloud && occupies(worker) ? [worker.cloud.branch] : []));

export interface CrewAtWork extends CrewRun { overseer: string; mainDir: string }

// Every crew that starts work by itself, with the main folder of its clone. In one that is gone nobody can work.
function cloneFolders(db: Database) {
  return db.query<{ commonDir: string; mainDir: string; project: string }, []>("SELECT common_dir AS commonDir, main_dir AS mainDir, project FROM clones").all();
}

export const crewClones = (hub: Hub) => read(hub, cloneFolders);

export function crewsAtWork(db: Database): CrewAtWork[] {
  const folders = new Map(cloneFolders(db).map(({ commonDir, mainDir }) => [commonDir, mainDir]));
  return readCrews(db, 0).runs.flatMap((run) => {
    const { overseer, state, commonDir } = run, mainDir = folders.get(commonDir);
    return state === "running" && overseer !== undefined && mainDir !== undefined && existsSync(commonDir) ? [{ ...run, overseer, mainDir }] : [];
  });
}

const columns = (names: Record<string, string>) => Object.entries(names).map(([field, column]) => `${column} AS ${field}`).join(", ");

// A field without a value is not there at all, as in every row a rule makes.
function asRow<Row extends object>(stored: Row): Row {
  for (const [field, value] of Object.entries(stored)) {
    if (value === null) Reflect.deleteProperty(stored, field);
    else if (field === "cloudRefill") {
      const saved = parseJson(value);
      Reflect.set(stored, field, validRefill(saved) ? saved : "invalid");
    } else if (KEPT_AS_TEXT.has(field)) Reflect.set(stored, field, JSON.parse(value));
    else if (field === "astray") Reflect.set(stored, field, true);
  }
  return stored;
}

function asValue(value: unknown): SQLQueryBindings {
  if (value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  return value === true ? 1 : JSON.stringify(value);
}

function readQueue(db: Database): SlotQueue<Waiting> {
  const rows = db.query<{ position: number; run: string; target: string; offeredUntil: number | null }, []>(
    "SELECT position, run, target, offered_until AS offeredUntil FROM slot_queue ORDER BY position").all();
  return {
    places: rows.map(({ position, run, target, offeredUntil }) => ({ position, demand: { crew: run, target }, ...(offeredUntil !== null && { offeredUntil }) })),
  };
}

// Also for a transaction of somebody else's, like the move from the old files.
export function saveCrews(db: Database, before: Crews, after: Crews): NewEvent[] | "bookkeeping" {
  if (after.claims !== before.claims) throw Error("the crews' store doesn't save claims");
  for (const run of after.runs) {
    if (run.cloudRefill === undefined || run.cloudRefill === "invalid" && before.runs.some(r => r.id === run.id && r.cloudRefill === "invalid")) continue;
    if (!validRefill(run.cloudRefill) || run.cloudWorkers !== undefined) throw Error("invalid cloud refill");
  }
  saveRows(db, "runs", RUN, before.runs, after.runs);
  if (stopsOlder(db, REFILL_WRITER) && after.runs.some(run => run.cloudRefill !== undefined))
    writeMeta(db, "min_writer", String(REFILL_WRITER));
  if (stopsOlder(db, DESTINATION_WRITER) && after.workers.some(w => w.cloud?.profile || w.moveToCloud?.destination))
    writeMeta(db, "min_writer", String(DESTINATION_WRITER));
  saveRows(db, "workers", WORKER, before.workers, after.workers);
  saveRows(db, "rotations", ROTATION, before.rotations, after.rotations);
  if (!isDeepStrictEqual(before.queue.places, after.queue.places)) saveQueue(db, after.queue);
  const events = [
    ...after.runs.flatMap((run) => runEvent(before.runs.find(({ id }) => id === run.id), run)),
    ...after.workers.flatMap((worker) => workerEvent(before.workers.find(({ id }) => id === worker.id), worker)),
  ];
  return events.length ? events : "bookkeeping";
}

// Only the fields that changed. A newer plugin may keep more in a row than this one knows.
function saveRows<Row extends { id: string }>(db: Database, table: string, names: Record<keyof Row, string>, before: readonly Row[], after: readonly Row[]): void {
  const known = new Map(before.map((row) => [row.id, row]));
  const fields = Object.keys(names) as (keyof Row)[];
  for (const row of after) {
    const was = known.get(row.id);
    known.delete(row.id);
    const changed = fields.filter((field) => !isDeepStrictEqual(was?.[field], row[field]));
    if (!changed.length) continue;
    const values = changed.map((field) => asValue(row[field]));
    if (was) db.run(`UPDATE ${table} SET ${changed.map((field) => `${names[field]} = ?`).join(", ")} WHERE id = ?`, [...values, row.id]);
    else db.run(`INSERT INTO ${table} (${changed.map((field) => names[field]).join(", ")}) VALUES (${changed.map(() => "?").join(", ")})`, values);
  }
  if (known.size) throw Error(`a row of ${table} is never deleted`);
}

function saveQueue(db: Database, { places }: SlotQueue<Waiting>): void {
  db.run("DELETE FROM slot_queue");
  for (const { position, demand, offeredUntil } of places)
    db.run("INSERT INTO slot_queue (position, run, target, offered_until) VALUES (?, ?, ?, ?)", [position, demand.crew, demand.target, offeredUntil ?? null]);
}

function runEvent(was: CrewRun | undefined, run: CrewRun): NewEvent[] {
  if (was && isDeepStrictEqual(was, run)) return [];
  const name = run.spec ? `The crew on ${run.spec}` : "The crew of the whole board";
  const what = !was ? "started" : run.state !== was.state ? `is ${run.state}`
    : run.overseer !== was.overseer ? run.overseer ? `is directed by session ${run.overseer} now` : "was handed off" : "changed its limits";
  return [{ project: run.project, kind: "crew-changed", ...(run.spec && { spec: run.spec }), text: `${name} ${what}.` }];
}

function workerEvent(was: Worker | undefined, worker: Worker): NewEvent[] {
  const { project, spec, target, kind, leftWhy } = worker;
  const about = { project, spec, ...(kind === "execute" && { phase: target }) };
  if (worker.astray && !was?.astray && !worker.closing?.takenOver) return [{ ...about, kind: "crew-changed", text: `The worker on ${nameOf(worker)} runs again, and its place was taken.` }];
  if (was?.state === worker.state) return [];
  const why = leftWhy ? `: ${leftWhy}` : "";
  switch (worker.state) {
    case "starting": case "uncertain": return [];
    case "started": return [{ ...about, kind: "worker-started", text: `A worker is on ${nameOf(worker)}.` }];
    case "ended": return [{ ...about, kind: "worker-ended", text: `The worker on ${nameOf(worker)} ended${why}.` }];
    case "released": return [{ ...about, kind: "worker-ended", text: `The session on ${nameOf(worker)} ${leftWhy ?? "gave it back"}.` }];
    case "withdrawn": return [{ ...about, kind: "worker-ended", text: `The start on ${nameOf(worker)} came to nothing${why}.` }];
  }
}
