import type { HeldClaim } from "../claims/rules";
import { prClaimGroup } from "../claims/pr-claim";
import type { Runner } from "../core/run";
import { livenessOf, type Liveness } from "../runtime/liveness";
import { closedWork } from "./closed-work";
import { awaitedWork, type AtWork } from "./held-work";
import type { Hold } from "./holds";
import { unlandedWork, type LandedWorld } from "./read-landed-work";
import { isSession, occupies, type Worker } from "./rules/crews";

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
  return { holds, claims: world.claims.map((held) => claimHoldOf(held, workers)), unlanded, awaited: awaitedWork(holds, { workers: [] }, unlanded),
    closed: closedWork({ ok: true, value: workers }, unlanded) };
}

function holdOf({ id, kind, spec, target, session, state }: Worker, seen: ReadonlyMap<string, { liveness: Liveness }>): Hold {
  const liveness: Liveness = state === "started" ? seen.get(id)?.liveness ?? { kind: "unknown", reason: "nobody asked its host" } : { kind: "unknown", reason: "it is starting" };
  return { source: "reservation", target: { kind, spec, id: target }, launchKey: id, ...(session !== undefined && { workerId: session }), liveness };
}

// A claim whose session has a row is that worker's. The tick settles the others.
function claimHoldOf({ claim, status }: HeldClaim, workers: readonly Worker[]): Hold {
  const { spec, phase, sessionId } = claim;
  const group = prClaimGroup(phase);
  const running = workers.some((worker) => occupies(worker) && isSession(worker, sessionId));
  return { source: "claim", target: group === undefined ? { kind: "execute", spec, id: phase } : { kind: "babysit", spec, id: group }, workerId: sessionId,
    liveness: status === "remote" ? livenessOf({ runtime: "other-machine" }) : running ? { kind: "running" } : { kind: "unknown", reason: "its session has no worker's row" } };
}
