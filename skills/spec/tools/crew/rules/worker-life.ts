import type { Result } from "../../core/result";
import type { Liveness } from "../../runtime/liveness";
import type { StartLookup } from "../../runtime/worker-host";
import { clashWith, fullCrew, occupies, releasing, withWorker, type Crews, type Worker, type WorkerState } from "./crews";
import { startRefusal } from "./takeover";

// A worker's row from its slot to its end, and what may be concluded from what was seen.

const NEXT: Record<WorkerState, readonly WorkerState[]> = {
  starting: ["starting", "uncertain", "withdrawn"],
  uncertain: ["uncertain", "started", "ended", "withdrawn"],
  started: ["ended", "released"],
  ended: ["ended", "uncertain", "started"],
  released: ["released", "uncertain", "started"],
  withdrawn: ["withdrawn", "started"],
};

const refuse = (reason: string) => ({ ok: false, reason } as const);

// The one way a row changes after it got its place. What was seen saves whoever saw it, also after a takeover. Sending
// work needs the overseer of a running crew.
export function changeWorker(crews: Crews, by: string, from: Worker, to: Worker): Result<Crews> {
  if (!NEXT[from.state].includes(to.state)) return refuse(`a worker that is ${from.state} can't become ${to.state}`);
  const returns = occupies(to) && !occupies(from);
  const refused = (to.state === "uncertain" && from.state !== "uncertain" ? sendRefusal(crews, by, from, to) : undefined)
    ?? (returns ? releasing(crews, to) : undefined)
    // What it holds already is a fact. Only taking something new can clash.
    ?? (returns || to.cwd !== from.cwd ? clashWith(crews, to) : undefined);
  return refused ? refuse(refused) : { ok: true, value: withWorker(crews, to) };
}

function sendRefusal(crews: Crews, by: string, from: Worker, to: Worker): string | undefined {
  if (to.run === undefined) return undefined;
  const run = crews.runs.find(({ id }) => id === to.run);
  return startRefusal(run, by) ?? (run && !occupies(from) ? fullCrew(crews, run, to.kind) : undefined);
}

export function withdrawn(worker: Worker, why: string, now: number): Worker {
  return { ...worker, state: "withdrawn", leftAt: now, leftWhy: why };
}

export function ended(worker: Worker, why: string, now: number): Worker {
  const { wake: _, ...rest } = worker;
  return { ...rest, state: "ended", leftAt: now, leftWhy: why };
}

// A host may still act on a request whose sender died. After this long it doesn't.
const LATEST_ARRIVAL_MS = 2 * 60_000;

const canStillArrive = ({ sentAt }: Worker, now: number) => now - (sentAt ?? now) < LATEST_ARRIVAL_MS;

// What a start is, after its host was asked. Undefined: nobody can tell yet, and it keeps its place.
export function afterStartLookup(worker: Worker, lookup: StartLookup, now: number): Worker | undefined {
  if (lookup.kind === "found") return { ...worker, state: "started", session: lookup.worker.id };
  return lookup.kind === "absent" && !canStillArrive(worker, now) ? withdrawn(worker, "it was sent and never arrived", now) : undefined;
}

// The same for a wake-up. Claude can't say that a message never arrived, so the end of the worker decides then.
export function afterWakeLookup(worker: Worker, seen: { delivered: boolean; liveness: Liveness }, now: number): Worker | undefined {
  const { wake: _, ...rest } = worker;
  if (seen.delivered || seen.liveness.kind === "running") return { ...rest, state: "started" };
  return seen.liveness.kind === "ended" && !canStillArrive(worker, now) ? ended(worker, "its last message was never confirmed", now) : undefined;
}
