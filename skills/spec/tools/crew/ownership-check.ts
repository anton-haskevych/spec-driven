import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { claimDocumentsHere } from "../claims/on-this-computer";
import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";
import { readLocalPlans, type PlanReadDeps, type PlanSource } from "../plan/read-plans";
import { ghClient } from "../pr/gh";
import { crewId, sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { workersOf } from "./read-workers";
import { claimIdOf, endInTheWay, refusedFor, type CurrentWork } from "./released-refusal";
import { isSession, occupies, type Worker } from "./rules/crews";
import { writeCommand, writeTarget, type SavedPlans, type Target } from "./write-command";

// Until the crews are rows everywhere, a caller that has them brings them.
type Deps = PlanReadDeps & { workers?: typeof workersOf };

// Its rows as a crew worker. Empty for every other session.
function workersBy(repository: string, own: SessionRef, { workers: read = workersOf }: Deps): Worker[] {
  const workers = read(repository);
  return workers.ok ? workers.value.filter((worker) => isSession(worker, crewId(own))) : [];
}

const hasEnded = ({ state }: Worker) => state === "ended";

// A claim can outlive its worker for a moment. It is no work the caller holds then.
function currentWork(repository: string, own: SessionRef, workers: readonly Worker[], runner: Runner): CurrentWork[] {
  const claims = claimDocumentsHere(gitAt(repository, runner), CLAUDE_CODE_SOURCE);
  const claimed = (claims.ok ? claims.value : []).filter(({ claim }) => sameSession(claim.ref, own))
    .map(({ claim }) => ({ spec: claim.spec, id: claim.phase, cwd: claim.workspace }));
  const placed = workers.filter(occupies).map((worker) => ({ spec: worker.spec, id: claimIdOf(worker), cwd: worker.cwd ?? "" }));
  return [...claimed, ...placed].filter((work) =>
    !workers.some((worker) => hasEnded(worker) && worker.spec === work.spec && claimIdOf(worker) === work.id.toLowerCase()));
}

// Looked up before the lease, because GitHub may be slow. Only a worker that ended pays for it.
function prBranch(cwd: string, target: Target | undefined, own: SessionRef, deps: Deps): string | undefined {
  if (target?.kind !== "pr") return;
  const { runner } = deps;
  const common = gitCommonDir(gitAt(cwd, runner));
  if (!common.ok || !workersBy(realpathSync.native(common.value), own, deps).some(hasEnded)) return;
  const pr = ghClient(cwd, runner).prView(target.number);
  return pr.ok ? pr.value.headRefName : undefined;
}

// The plan as last fetched, read only for a command whose target depends on it.
function savedPlans(cwd: string, deps: PlanReadDeps): SavedPlans {
  let plans: PlanSource | undefined;
  const open = () => (plans ??= readLocalPlans(cwd, deps, new Date()));
  return { state: spec => open().state(spec), joined: spec => open().joined(spec) };
}

// The caller's own ended launch that a write would go against. Every other session passes after one read of the rows.
export function ownEndInTheWay(cwd: string, args: readonly string[], own: SessionRef | undefined, deps: Deps): (repository: string) => Worker | undefined {
  const target = own && writeTarget(args);
  if (!own || !target) return () => undefined;
  const branch = prBranch(cwd, target, own, deps);
  return (repository) => {
    const workers = workersBy(repository, own, deps);
    const ended = workers.filter(hasEnded);
    if (!ended.length) return;
    const command = writeCommand(target, savedPlans(cwd, deps), cwd, branch);
    return endInTheWay(ended, command, currentWork(repository, own, workers, deps.runner), cwd);
  };
}

// Refuses the writes of a worker whose crew launch was closed.
export function ownershipCheck(...asked: Parameters<typeof ownEndInTheWay>) {
  const inTheWay = ownEndInTheWay(...asked);
  return (stateDir: string): string | undefined => {
    const ended = inTheWay(realpathSync.native(dirname(stateDir)));
    return ended && refusedFor(ended);
  };
}
