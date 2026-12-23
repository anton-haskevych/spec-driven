import { existsSync } from "node:fs";
import { claimOfRow } from "../claims/claim-row";
import { claimsOf } from "../claims/claim-store";
import { isHere } from "../claims/on-this-computer";
import { releaseClaim } from "../claims/release";
import { releaseOfEnded, type LeftBehind } from "../claims/release-rules";
import { gitRemotePort } from "../claims/remote";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import type { Looked } from "./actions/tick";
import { claimantOf, claimedWork } from "./claimant";
import { holdForRelease } from "./crew-store";
import type { ProjectCrews } from "./project-crews";
import { isSession, occupies, sameWork, type Worker } from "./rules/crews";
import { commitsOnNoRemote, uncommittedPaths } from "../workspaces/changes";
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
}

// A person's claim stays while their work is only in its folder. That of a crew's worker goes, because its crew goes on there.
export async function releaseEndedClaims({ crews, root, runner, by, workers }: Settling): Promise<Released> {
  const { hub, store, project } = crews;
  const result: Released = { done: [], waiting: [] };
  const origin = gitRemotePort(gitAt(root, runner));
  const claims = claimsOf(hub, project);
  for (const claim of claims.ok ? claims.value.filter((each) => isHere(each)) : []) {
    const isTheirs = (worker: Worker) => worker.project === project && isSession(worker, claim.session);
    const rows = store.read().workers.filter(isTheirs);
    if (rows.some(occupies)) continue;
    const worker = claimantOf(rows, project, claimOfRow(claim));
    const liveness = await workers.liveness(worker);
    // One that was given up and runs all the same keeps its claim.
    const isGivenUp = liveness.kind === "unknown" && rows.some((row) => row.closing?.givenUp && sameWork(row, claimedWork(project, claim)));
    if (liveness.kind !== "ended" && !isGivenUp) continue;
    const crewGoesOn = isGivenUp || store.read().runs.some(({ id, state }) => id === worker.run && state !== "finished");
    const verdict = releaseOfEnded(claim, { machine: claim.machine, liveness: { kind: "ended" }, left: crewGoesOn ? NOTHING_LEFT : leftIn(claim.cwd, runner), returning: false, crewGoesOn });
    if (!verdict.ok) continue;
    const lease = holdForRelease(hub, claim, by, workers.now());
    // It has its place again, or somebody else releases it at this moment.
    if (!lease.ok) continue;
    try {
      const released = releaseClaim(hub, origin, claim);
      if (released.kind === "stays") result.waiting.push(waitingLine(worker, released.reason));
      // The end of a crew's worker is told by its crew.
      else if (worker.run === undefined) result.done.push(`Settled: ${worker.title} · its session ended. The phase is free again.`);
    } finally { bookkeeping.giveBackLease(hub, lease.value); }
  }
  return result;
}

const NOTHING_LEFT: LeftBehind = { files: 0, commits: 0 };

function leftIn(cwd: string, runner: Runner): LeftBehind {
  if (!existsSync(cwd)) return NOTHING_LEFT;
  const git = gitAt(cwd, runner), edited = uncommittedPaths(git), ahead = commitsOnNoRemote(git);
  if (!edited.ok) return { unread: edited.reason };
  if (!ahead.ok) return { unread: ahead.reason };
  return { files: edited.value.length, commits: ahead.value.kind === "count" ? ahead.value.commits : 0 };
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
