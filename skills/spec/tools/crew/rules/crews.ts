import { prClaimId } from "../../claims/pr-claim";
import type { ClaimRow } from "../../claims/release-rules";
import type { RuntimeId } from "../../runtime/sessions";
import type { SendAttempt } from "../../runtime/worker-host";
import type { SlotQueue } from "./slot-queue";

// The crews of one computer, as the hub keeps them. The rules beside this file say how they may change.

export interface CrewRun {
  id: string;
  project: string;
  // Without one it runs the whole board.
  spec?: string;
  // The session that directs it. None after it was handed off.
  overseer?: string;
  state: "running" | "paused" | "finished";
  // How many of each it may have at a time.
  workers: number;
  babysitters: number;
}

export type WorkerState =
  // It has a slot and nothing was sent.
  | "starting"
  // Its start or its wake-up was sent and nobody knows what came of it.
  | "uncertain"
  | "started"
  // Proven by livenessOf.
  | "ended"
  // An open session gave its phase back.
  | "released"
  // It never started.
  | "withdrawn";

// One launch, or an ordinary session that took a phase. One field per column.
export interface Worker {
  id: string;
  project: string;
  // An ordinary session belongs to no crew.
  run?: string;
  host: RuntimeId;
  kind: "execute" | "babysit";
  spec: string;
  // The phase, or a babysitter's PR group.
  target: string;
  title: string;
  state: WorkerState;
  // Only for phases.
  slot?: number;
  // Its folder, once it was placed.
  cwd?: string;
  // The process that sends its start or its wake-up. Nobody can say "it never arrived" while that one may still run.
  sender?: string;
  sentAt?: number;
  // What finds a Codex start again: the thread it was sent to and the digest of the message.
  thread?: string;
  digest?: string;
  // How its host names it.
  session?: string;
  // What finds a wake-up again. Kept as text.
  wake?: SendAttempt;
  leftAt?: number;
  leftWhy?: string;
  // It left, somebody resumed it, and its place was taken. It keeps others out of its folder.
  astray?: true;
}

export interface Waiting { crew: string; target: string }

export interface Crews {
  runs: readonly CrewRun[];
  workers: readonly Worker[];
  claims: readonly ClaimRow[];
  queue: SlotQueue<Waiting>;
}

export type Work = Pick<Worker, "project" | "kind" | "spec" | "target">;

export function occupies({ state }: Pick<Worker, "state">): boolean {
  return state === "starting" || state === "uncertain" || state === "started";
}

export function sameWork(a: Work, b: Work): boolean {
  return a.project === b.project && a.kind === b.kind && a.spec === b.spec && a.target === b.target;
}

export function nameOf({ kind, spec, target }: Work): string {
  return kind === "execute" ? `phase ${target} of ${spec}` : `PR group ${target} of ${spec}`;
}

// Two workers never share a target, a folder or a slot.
export function clashWith({ workers }: Pick<Crews, "workers">, worker: Worker): string | undefined {
  const { cwd, slot, id } = worker;
  for (const other of workers) {
    if (other.id === id) continue;
    if (cwd !== undefined && other.cwd === cwd && (occupies(other) || other.astray)) return `the worker on ${nameOf(other)} is in ${cwd}`;
    if (!occupies(other)) continue;
    if (sameWork(other, worker)) return `${nameOf(worker)} has a worker already`;
    if (slot !== undefined && other.slot === slot) return `slot ${slot} is taken by ${nameOf(other)}`;
  }
  return undefined;
}

export function withWorker(crews: Crews, worker: Worker): Crews {
  const known = crews.workers.some(({ id }) => id === worker.id);
  return { ...crews, workers: known ? crews.workers.map((other) => other.id === worker.id ? worker : other) : [...crews.workers, worker] };
}

export function fullCrew({ workers }: Crews, run: CrewRun, kind: Worker["kind"]): string | undefined {
  const busy = workers.filter((worker) => occupies(worker) && worker.run === run.id && worker.kind === kind).length;
  const cap = kind === "execute" ? run.workers : run.babysitters;
  return busy < cap ? undefined : `this crew has its ${cap} ${kind === "execute" ? "workers" : "babysitters"} already`;
}

const claimOf = ({ claims }: Crews, { project, spec, kind, target }: Work) =>
  claims.find((claim) => claim.project === project && claim.spec === spec && claim.phase === (kind === "execute" ? target : prClaimId(target)));

export function claimedBy(crews: Crews, work: Work & { session?: string }): string | undefined {
  const claim = claimOf(crews, work);
  return claim && claim.session !== work.session ? `${nameOf(work)} is claimed by session ${claim.session} in ${claim.cwd}` : undefined;
}

export function releasing(crews: Crews, work: Work): string | undefined {
  return claimOf(crews, work)?.releasing ? `the claim on ${nameOf(work)} is being released. Try again in a moment` : undefined;
}
