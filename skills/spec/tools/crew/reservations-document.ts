import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { terminalWord } from "../launch/request";
import { launchTitle } from "../launch/title";
import { crewId, sessionKey } from "../runtime/identity";
import { validReservation, type OwnedWorker, type StartingWorker, type WorkerHandle, type WorkerReservation } from "./worker-ownership";

export type ReservedWorker = StartingWorker | OwnedWorker;

export function reservationOf(worker: ReservedWorker): WorkerReservation {
  return "reservation" in worker ? worker.reservation : worker.handle.reservation;
}

export function workerTitle({ kind, spec, id }: WorkerReservation["target"]) {
  return kind === "execute" ? launchTitle(spec, kind, id) : [spec, kind, id].join(" ");
}

// The id a worker has in the run file.
export function receiptId(row: ReservedWorker) {
  return "handle" in row ? crewId(row.handle.session) : row.backgroundId;
}

// The confirmed worker of a reservation, on either host. A Claude job has no turn of its own, so its short id stands in.
export function handleOf(row: ReservedWorker): WorkerHandle | undefined {
  if ("handle" in row) return row.state === "owned" ? row.handle : undefined;
  const { reservation, session, backgroundId } = row;
  return session && backgroundId ? { reservation, session, turn: backgroundId } : undefined;
}

export function targetKey({ kind, spec, id }: WorkerReservation["target"]): string {
  return JSON.stringify([kind, spec, id.toLowerCase()]);
}

function token(value: unknown): boolean {
  return typeof value === "string" && value.trim() === value && terminalWord(value);
}

function knownKeys(record: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(record).every(key => keys.includes(key));
}

function validSession(value: unknown, reservation: WorkerReservation): boolean {
  return isRecord(value) && knownKeys(value, ["id", "source"]) && token(value.id) && isDeepStrictEqual(value.source, reservation.source);
}

function validWorker(value: unknown): value is ReservedWorker {
  if (!isRecord(value)) return false;
  const { state, reservation, session, handle, pending } = value;
  if (state === "starting" || state === "outcome-unknown") {
    return knownKeys(value, ["state", "reservation", "session", "backgroundId", "inputDigest"]) && validReservation(reservation)
      && (value.inputDigest === undefined || (state === "outcome-unknown" && session !== undefined
        && reservation.source.runtime === "codex" && typeof value.inputDigest === "string" && /^[a-f0-9]{64}$/.test(value.inputDigest)))
      && (!reservation.endedLaunchKey || (state === "outcome-unknown" && !!session && !!value.backgroundId
        && reservation.target.kind === "execute" && !reservation.run.startsWith("independent/")))
      && (value.backgroundId === undefined || (state === "outcome-unknown" && token(value.backgroundId)
        && reservation.source.runtime === "claude"))
      && (session === undefined || (state === "outcome-unknown" && validSession(session, reservation)));
  }
  if (!knownKeys(value, ["state", "handle", "pending"]) || !isRecord(handle)
    || !knownKeys(handle, ["reservation", "turn", "session"]) || !validReservation(handle.reservation)
    || handle.reservation.endedLaunchKey || !validSession(handle.session, handle.reservation) || !token(handle.turn)) return false;
  if (pending === undefined) return state === "owned" || state === "superseded";
  if (!isRecord(pending) || !knownKeys(pending, ["id", "action"]) || !token(pending.id)
    || (pending.action !== "interrupt" && pending.action !== "archive")) return false;
  return state === "superseded" || state === "control-outcome-unknown"
    || (state === "stopping" && pending.action === "interrupt")
    || (state === "archive-pending" && pending.action === "archive");
}

function consistent(workers: readonly ReservedWorker[], repository: string): boolean {
  const generations = new Map<string, string>();
  const launches = new Set<string>();
  const slots = new Set<string>();
  const targets = new Set<string>();
  const sessions = new Set<string>();
  for (const worker of workers) {
    const r = reservationOf(worker);
    if (r.repository !== repository || (generations.has(r.run) && generations.get(r.run) !== r.generation)) return false;
    generations.set(r.run, r.generation);
    const session = "handle" in worker ? worker.handle.session : worker.session;
    if (session) {
      const key = JSON.stringify([r.machine, r.user, sessionKey(session)]);
      if (sessions.has(key)) return false;
      sessions.add(key);
    }
    launches.add(r.launchKey);
    slots.add(JSON.stringify([r.run, r.target.kind, r.slot]));
    targets.add(targetKey(r.target));
  }
  return [launches, slots, targets].every(keys => keys.size === workers.length);
}

export function reservationDocument(text: string, repository: string): ReservedWorker[] | undefined {
  const parsed = parseJson(text);
  if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !Array.isArray(parsed.workers) || !parsed.workers.length
    || !parsed.workers.every(validWorker) || !consistent(parsed.workers, repository)) return;
  const { workers } = parsed;
  if (text === JSON.stringify({ schemaVersion: 1, workers })) return workers;
}
