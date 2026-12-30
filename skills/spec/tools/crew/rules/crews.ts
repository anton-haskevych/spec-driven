import { prClaimId } from "../../claims/pr-claim";
import type { WorkKind } from "../../core/work-kind";
import type { ClaimRow } from "../../claims/claim-row";
import type { RuntimeId } from "../../runtime/sessions";
import type { HostKey, SendAttempt } from "../../runtime/worker-host";
import type { CloudDestination } from "./cloud-destination";
import { cloudLimit, refillText, type CloudRefill } from "./refill";
import type { CloudRun } from "./cloud-run";
import type { Rotation } from "./rotation";
import type { SlotQueue } from "./slot-queue";

// The crews of one computer, as the hub keeps them. The rules beside this file say how they may change.

export interface CrewRun {
  // New for every start, also under the same name.
  id: string;
  project: string;
  // The clone it works in. Two clones of one project share the project.
  commonDir: string;
  // Without one it runs the whole board.
  spec?: string;
  // The session that directs it. None after it was handed off.
  overseer?: string;
  // The Claude folder of its overseer, where its new workers start too.
  home?: string;
  // Whose work it takes, beside work that nobody owns.
  runner: string;
  state: "running" | "paused" | "finished";
  // How many of each it may have at a time.
  workers: number;
  babysitters: number;
  cloudWorkers?: number;
  cloudRefill?: CloudRefill | "invalid";
  startedAt: number;
  finishedAt?: number;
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

// What a worker was given when it was sent.
export interface LaunchFacts {
  // The kind its phase had then. None: a babysitter, or an older version sent it.
  work?: WorkKind;
  head?: string;
  // A digest of the phase's tasks as they stood.
  progress?: string;
  hold?: true;
  // Which review of its PR it was sent for.
  review?: string;
  // Every task was done and only its commits were missing on the shared branch.
  mergeBack?: true;
  // Of the plugin.
  revision?: string;
  // Claude's folder it was started from. Another one knows nothing of it.
  home?: string;
  person?: string;
}

// What was found in its folder and on the board when its end was proven. It decides how often a phase is tried again.
export interface Closing {
  endHead?: string;
  ownCommits?: number;
  doneTasks?: readonly string[];
  // Those that the board says were finished after its launch. None for a plan in files, which has no times.
  doneSinceLaunch?: readonly string[];
  // It asked something about its phase. What it could do then waits for a person.
  asked?: true;
  // Somebody told it to stop before it claimed its phase. That was a person's choice, so nothing starts it again by itself.
  stoodDown?: true;
  declined?: { home: string };
  // Nobody could tell whether it still ran, and a person said that it is over. Counts like a proven end.
  givenUp?: true;
  // A person gave its phase to another session. It may still run, and has no way back to its place.
  takenOver?: true;
}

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
  madeAt: number;
  state: WorkerState;
  // Only for phases, and only on this computer.
  slot?: number;
  // Its folder, once it was placed.
  cwd?: string;
  branch?: string;
  launch?: LaunchFacts;
  // The process that sends its start or a message. Nobody can say "it never arrived" while that one may still run.
  sender?: string;
  sentAt?: number;
  // What finds a Codex start again: the thread it was sent to and the digest of the message.
  thread?: string;
  digest?: string;
  // How its host names it. Claude says the short id when it starts one, everything else names it by the full one.
  session?: string;
  // The turn its first message started.
  turn?: string;
  enteredAt?: number;
  claimedAt?: number;
  // A message on its way, as what finds it again.
  message?: SendAttempt & { instructions?: readonly string[] };
  // The ids of the person's instructions it was given or heard of. None at all: an older version started it. A message on its
  // way has those that it knows once that arrived.
  knownInstructions?: readonly string[];
  // What proves that a Codex worker ended by itself.
  shutdown?: string;
  leftAt?: number;
  leftWhy?: string;
  closing?: Closing;
  // It left, somebody resumed it, and its place was taken. It keeps others out of its folder.
  astray?: true;
  // It runs in the cloud. Without it, on this computer.
  cloud?: CloudRun;
  // A resumed worker can predate another attempt. In that case the move follows that attempt.
  moveToCloud?: { notes: readonly string[]; destination?: CloudDestination; after?: string };
}

// One that is on no board. The overseer asked it for its crew.
export interface CrewQuestion {
  number: number;
  spec?: string;
  phase?: string;
  text: string;
  askedAt: number;
  answer?: string;
  answeredAt?: number;
}

export interface Waiting { crew: string; target: string }

export interface Crews {
  runs: readonly CrewRun[];
  workers: readonly Worker[];
  claims: readonly ClaimRow[];
  queue: SlotQueue<Waiting>;
  rotations: readonly Rotation[];
}

export type Work = Pick<Worker, "project" | "kind" | "spec" | "target">;

export function occupies({ state }: Pick<Worker, "state">): boolean {
  return state === "starting" || state === "uncertain" || state === "started";
}

export const cloudKey = (host: RuntimeId) => `${host}-cloud` as const;
export const hostKey = ({ host, cloud }: Pick<Worker, "host" | "cloud">): HostKey => cloud ? cloudKey(host) : host;

// A phase on this computer takes one of its slots and counts for its crew's limit. A cloud worker does neither.
export const takesSlot = ({ kind, cloud }: Pick<Worker, "kind"> & { cloud?: unknown }): boolean => kind === "execute" && cloud === undefined;

export function sameWork(a: Work, b: Work): boolean {
  return a.project === b.project && a.kind === b.kind && a.spec === b.spec && a.target === b.target;
}

// Whoever was on it can have changed something that is written down nowhere. One that was withdrawn, declined or stopped before its claim
// never began. In the cloud only one that works is told to stop.
export const wasBegunBefore = ({ workers }: Pick<Crews, "workers">, worker: Work & Pick<Worker, "id">): boolean =>
  workers.some((other) => other.id !== worker.id && sameWork(other, worker) && (other.state === "released" || (other.state === "ended" && (!other.closing?.stoodDown || (other.cloud !== undefined && !other.closing.declined)))));

export function nameOf({ kind, spec, target }: Work): string {
  return kind === "execute" ? `phase ${target} of ${spec}` : `PR group ${target} of ${spec}`;
}

const SHORT_ID = /^[\da-f]{8}$/;

export function isSession({ session }: { session?: string }, id: string): boolean {
  return session === id || (session !== undefined && SHORT_ID.test(session) && id.startsWith(session + "-"));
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

// How many of each it may have, as people read it. Nobody who never asked for the cloud reads about it.
export const limitsText = (run: CrewRun, busyInCloud?: number): string =>
  [`${run.workers} workers, ${run.babysitters} babysitters`, refillText(run, busyInCloud)].filter(Boolean).join(", ");

// Each start makes a folder on this computer first, so the number for the cloud doesn't count in full.
const MOST_FOR_THE_CLOUD = 3;
export const startsAtOnce = (run: Pick<CrewRun, "workers" | "cloudWorkers" | "cloudRefill">): number => Math.max(1, run.workers, Math.min(cloudLimit(run), MOST_FOR_THE_CLOUD));

// Also those that a person named.
export const ofCrewInCloud = ({ workers }: Pick<Crews, "workers">, run: Pick<CrewRun, "id">): number =>
  workers.filter((worker) => worker.cloud && worker.run === run.id && occupies(worker)).length;

// Of every crew and project on this computer, as the slots count.
export const inTheCloud = ({ workers }: Pick<Crews, "workers">): number => workers.filter((worker) => worker.cloud && occupies(worker)).length;

export const phasesOnSlots = ({ workers }: Pick<Crews, "workers">, run: Pick<CrewRun, "id">): number =>
  workers.filter((worker) => occupies(worker) && worker.run === run.id && takesSlot(worker)).length;

// Nothing limits whom a person sends to the cloud. This is about those the crew chose by itself.
export const fullCloud = (crews: Pick<Crews, "workers">, run: CrewRun, more: 0 | 1): string | undefined =>
  ofCrewInCloud(crews, run) + more <= cloudLimit(run) ? undefined : `this crew keeps ${cloudLimit(run)} workers in the cloud by itself`;

export function fullCrew(crews: Pick<Crews, "workers">, run: CrewRun, work: Pick<Worker, "kind" | "cloud">): string | undefined {
  if (work.cloud?.filled) return fullCloud(crews, run, 1);
  if (work.kind === "babysit") {
    const busy = crews.workers.filter((worker) => occupies(worker) && worker.run === run.id && worker.kind === "babysit").length;
    return busy < run.babysitters ? undefined : `this crew has its ${run.babysitters} babysitters already`;
  }
  return !takesSlot(work) || phasesOnSlots(crews, run) < run.workers ? undefined : `this crew has its ${run.workers} workers already`;
}

export const isClaimOn = (claim: ClaimRow, { project, spec, kind, target }: Work): boolean =>
  claim.project === project && claim.spec === spec && claim.phase === (kind === "execute" ? target : prClaimId(target));

const claimOf = ({ claims }: Crews, work: Work) => claims.find((claim) => isClaimOn(claim, work));

export function claimedBy(crews: Crews, work: Work & Pick<Worker, "session">): string | undefined {
  const claim = claimOf(crews, work);
  return claim && !isSession(work, claim.session) ? `${nameOf(work)} is claimed by session ${claim.session} in ${claim.cwd}` : undefined;
}

export function releasing(crews: Crews, work: Work): string | undefined {
  return claimOf(crews, work)?.releasing ? `the claim on ${nameOf(work)} is being released. Try again in a moment` : undefined;
}
