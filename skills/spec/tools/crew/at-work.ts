import type { HeldClaim } from "../claims/rules";
import { prClaimGroup } from "../claims/pr-claim";
import type { Runner } from "../core/run";
import type { Result } from "../core/result";
import { livenessOf, type Liveness } from "../runtime/liveness";
import { closedWork, type ClosedWork } from "./closed-work";
import { worldOf } from "./world-of-worker";
import { describeHold, executePicks, type Hold } from "./holds";
import { unlandedReason, type UnlandedPhase } from "./landed-work";
import type { AwaitedWork, Pick } from "./pick";
import { rowKey } from "../core/row-key";
import { unlandedWork, type LandedWorld } from "./read-landed-work";
import { isSession, occupies, type Worker } from "./rules/crews";

// Everybody else at work, without the start that is being checked.
export interface AtWork {
  holds: readonly Hold[];
  // Each claim with what is known of its session, ended ones too.
  claims: readonly Hold[];
  unlanded: readonly UnlandedPhase[];
  awaited: readonly AwaitedWork[];
  closed: ClosedWork;
}

interface Now {
  // The workers of this project, in the order they were made.
  workers: readonly Worker[];
  // What their hosts said last, by worker.
  seen: ReadonlyMap<string, { liveness: Liveness }>;
  world: LandedWorld & { claims: readonly HeldClaim[] };
  // Whose finished work is checked against the shared branch.
  specs: Iterable<string>;
  root: string;
  runner: Runner;
}

export function atWorkNow({ workers, seen, world, specs, root, runner }: Now): AtWork {
  const holds = workers.filter(occupies).map((worker) => holdOf(worker, seen));
  const unlanded = unlandedWork(world, specs, { workers }, root, runner);
  const closed = closedWork({ ok: true, value: workers }, unlanded);
  // The board shows a phase of a plan in files as open until its branch is merged.
  const isFinished = ({ spec, phase }: Pick) => worldOf(world, spec, closed.last({ spec, phase })?.cwd).states.get(spec)?.phases.some(({ id, done }) => id === phase && done) === true;
  return { holds, claims: world.claims.map((held) => claimHoldOf(held, workers)), unlanded, awaited: awaitedWork(holds, unlanded),
    closed: { ...closed, again: closed.again.filter((work) => !isFinished(work)) } };
}

// What dependents wait on: work somebody may still push, then finished work that has not landed.
function awaitedWork(holds: readonly Hold[], unlanded: readonly UnlandedPhase[]): AwaitedWork[] {
  const awaited = new Map<string, AwaitedWork>();
  const add = (work: AwaitedWork) => { if (!awaited.has(rowKey(work))) awaited.set(rowKey(work), work); };
  for (const hold of holds) for (const work of executePicks([hold])) add({ ...work, reason: describeHold(hold) });
  for (const { spec, phase, landed } of unlanded) add({ spec, phase, reason: unlandedReason(spec, landed) });
  return [...awaited.values()];
}

// A crew's worker that was sent to this folder and may still need it as it was. No session or claim shows it at first.
export function workerSentTo(workers: Result<readonly Worker[]>, folder: string): string | undefined {
  if (!workers.ok) return "nobody can tell whether a crew worker starts here";
  return workers.value.some((worker) => occupies(worker) && worker.run !== undefined && worker.cwd === folder) ? "a crew worker was sent here" : undefined;
}

function holdOf({ id, kind, spec, target, session, state, cwd }: Worker, seen: ReadonlyMap<string, { liveness: Liveness }>): Hold {
  const liveness: Liveness = state === "started" ? seen.get(id)?.liveness ?? { kind: "unknown", reason: "nobody asked its host" } : { kind: "unknown", reason: "it is starting" };
  return { source: "worker", ...(cwd && { cwd }), target: { kind, spec, id: target }, ...(session !== undefined && { workerId: session }), liveness };
}

// A claim whose session has a row is that worker's. The tick settles the others.
function claimHoldOf({ claim, status }: HeldClaim, workers: readonly Worker[]): Hold {
  const { spec, phase, sessionId } = claim;
  const group = prClaimGroup(phase);
  const running = workers.some((worker) => occupies(worker) && isSession(worker, sessionId));
  return { source: "claim", cwd: claim.workspace, target: group === undefined ? { kind: "execute", spec, id: phase } : { kind: "babysit", spec, id: group }, workerId: sessionId,
    liveness: status === "remote" ? livenessOf({ runtime: "other-machine" }) : running ? { kind: "running" } : { kind: "unknown", reason: "its session has no worker's row" } };
}
