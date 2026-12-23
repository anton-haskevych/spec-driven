import { hostname } from "node:os";
import { loadClaims } from "../claims/store";
import { gitAt, runnerName, stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import type { Looked } from "./actions/tick";
import { claimantOf, claimedWork } from "./claimant";
import { releaseExactClaim } from "./claim-recovery";
import { holdForRelease } from "./crew-store";
import type { ProjectCrews } from "./project-crews";
import { isSession, occupies, sameWork, type Worker } from "./rules/crews";
import { waitingLine } from "./tick-step";
import { knownWorker, type WorkerPorts } from "./worker-ports";

// What sessions that ended still hold: the claims of this clone, and at Claude a place in its list with an idle process.

export interface Released {
  done: string[];
  waiting: string[];
}

interface Settling {
  crews: ProjectCrews;
  root: string;
  runner: Runner;
  // Who releases. Only to tell two of them apart.
  by: string;
  workers: Pick<WorkerPorts, "liveness" | "now">;
  // Holds the clone's writer lease, because a claim is still a file.
  leased<T>(work: () => Promise<T>): Promise<Result<T>>;
}

export async function releaseEndedClaims({ crews, root, runner, by, workers, leased }: Settling): Promise<Released> {
  const { hub, store, project, commonDir } = crews;
  const result: Released = { done: [], waiting: [] };
  const git = gitAt(root, runner);
  const name = runnerName(git);
  for (const claim of loadClaims(stateDirIn(commonDir, "claims")).claims) {
    const { spec, phase, sessionId, workspace, claimedAt } = claim;
    const isTheirs = (worker: Worker) => worker.project === project && isSession(worker, sessionId);
    const rows = store.read().workers.filter(isTheirs);
    if (rows.some(occupies)) continue;
    const worker = claimantOf(rows, project, claim);
    const { kind } = await workers.liveness(worker);
    // One that was given up and runs all the same keeps its claim.
    const isGivenUp = kind === "unknown" && rows.some((row) => row.closing?.givenUp && sameWork(row, claimedWork(project, claim)));
    if (kind !== "ended" && !isGivenUp) continue;
    const lease = holdForRelease(hub, { project, spec, phase, session: sessionId, person: name.ok ? name.value : "", machine: hostname(), cwd: workspace, takenAt: claimedAt }, by, workers.now());
    // It has its place again, or somebody else releases it at this moment.
    if (!lease.ok) continue;
    try {
      const outcome = await leased(async () => releaseExactClaim(git, commonDir, claim, hostname(), () => !store.read().workers.some((row) => isTheirs(row) && occupies(row))));
      const released = outcome.ok ? outcome.value : { kind: "refused", reason: outcome.reason } as const;
      if (released.kind === "refused") result.waiting.push(waitingLine(worker, released.reason));
      // The end of a crew's worker is told by its crew.
      if (released.kind === "released" && worker.run === undefined) result.done.push(`Settled: ${worker.title} · its session ended. The phase is free again.`);
    } finally { bookkeeping.giveBackLease(hub, lease.value); }
  }
  return result;
}

// Claude keeps a session that ended in its list, idle. Only whoever saw the end removes it, and not when a person resumed it
// since. By worker, why one is still there.
export async function removeEndedSessions(looked: readonly Looked[], { stillEnded, hostOf }: Pick<WorkerPorts, "stillEnded" | "hostOf">): Promise<Map<string, string>> {
  const left = new Map<string, string>();
  for (const { worker, ran } of looked) {
    const row = "row" in ran ? ran.row : undefined;
    if (worker.host !== "claude" || worker.run === undefined || !occupies(worker) || row?.state !== "ended") continue;
    const stopped = await stillEnded(row) ? await hostOf(row).stop(knownWorker(row)) : undefined;
    if (stopped && !stopped.ok) left.set(worker.id, `its session is still listed (${stopped.reason})`);
  }
  return left;
}
