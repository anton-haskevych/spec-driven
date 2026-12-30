import { processGone, processHolder } from "../core/pid-file";
import type { CrewDeps } from "../crew/deps";
import { crewOn, type ProjectCrews } from "../crew/project-crews";
import { bookkeeping } from "../hub/change";
import { waitingForDocuments } from "../hub/document-tables";
import type { Hub } from "../hub/open";
import { rememberIssue, startResult, versionProblem, waitingStarts, type WaitingStart } from "../launch/document-starts";
import { ownSessionId } from "../sessions/own";
import { startCoordinator } from "./crew/background-ticks";
import { launchWorker } from "./crew/launch-worker";
import { startSpecBranch } from "./crew/spec-branch";
import { startOrTakeOver } from "./crew/start-crew";
import { launchCommand, systemLaunchDeps } from "./launch";

export async function resumeStarts(hub: Hub, project: string, current: CrewDeps, crews?: ProjectCrews, root?: string) {
  let retry = false;
  for (const row of waitingStarts(hub, project)) {
    if (root && root !== row.request.root) continue;
    if (row.versions.some(v => !v.landed)) continue;
    const turn = bookkeeping.takeLease(hub, "document start " + row.id, processHolder(process.pid), Date.now(), 600000, processGone);
    if (!turn.ok || !turn.value) continue;
    try {
      const job = waitingStarts(hub, project).find(item => item.id === row.id);
      if (!job) continue;
      const deps = { ...current, env: job.request.env };
      if (job.request.kind !== "launch") {
        if (!crews || crews.project !== project) continue;
        await resumeCrew(crews, job, deps);
      } else if (job.identity) await reconcile(hub, job, deps);
      else await resumeLaunch(hub, job, deps, crews);
    } catch (error) {
      startResult(hub, row.id, String(error));
    } finally {
      bookkeeping.giveBackLease(hub, turn.value);
    }
    retry ||= waitingStarts(hub, project).some(item => item.id === row.id);
  }
  return retry;
}

async function reconcile(hub: Hub, job: WaitingStart, deps: CrewDeps) {
  const identity = job.identity!;
  if (identity.thread) {
    const found = await deps.hosts[job.request.host].find(identity, true);
    if (found.kind === "found") startResult(hub, job.id, found.worker.id, true);
  } else {
    const live = deps.liveSessions();
    if (!live.ok) return;
    const match = live.value.find(s => s.cwd === identity.cwd && s.name === identity.title && !identity.others?.has(s.sessionId));
    if (match) startResult(hub, job.id, match.sessionId, true);
  }
}

async function resumeLaunch(hub: Hub, job: WaitingStart, deps: CrewDeps, crews?: ProjectCrews) {
  const { root, args } = job.request;
  let finished = false,
    uncertain = false;
  const said = await launchCommand(root, args, {
    ...systemLaunchDeps(root, { deps, crews }),
    deferred: {
      check: cwd => versionProblem(job.versions, cwd, deps.runner),
      record: identity => {
        if (versionProblem(job.versions, identity.cwd, deps.runner)) return false;
        if (identity.thread) return rememberIssue(hub, job.id, identity);
        const live = deps.liveSessions();
        return live.ok && rememberIssue(hub, job.id, { ...identity, others: new Set(live.value.map(s => s.sessionId)) });
      },
      result: opened => {
        finished = !!opened.confirmed;
        uncertain = !!opened.uncertain;
      },
      // Kept as waiting, it would open a window once the crew is gone.
      settled: () => {
        finished = true;
      },
    },
  });
  startResult(hub, job.id, uncertain ? "checking the original start" : said, finished);
}

async function resumeCrew(crews: ProjectCrews, job: WaitingStart, deps: CrewDeps) {
  const { hub, store } = crews,
    { root, args, run } = job.request;
  const owner = ownSessionId(deps.env);
  if (!owner) throw Error("cannot verify the requesting session");
  if (waitingForDocuments(hub.db, crews.project, job.spec)) return;
  if (run) {
    const before = store.read();
    if (!before.runs.some(row => row.id === run && row.overseer === owner && row.state === "running")) throw Error("original crew is no longer active");
    const worker = before.workers.find(row => row.id === job.id);
    if (!worker) {
      const said = await launchWorker(root, args, crews, deps, undefined, job);
      startResult(
        hub,
        job.id,
        said,
        store.read().workers.some(row => row.id === job.id && row.state === "started"),
      );
    } else if (worker.session) startResult(hub, job.id, worker.session, true);
    else startResult(hub, job.id, worker.leftWhy ?? "crew checking the original start");
    return;
  }
  let runHere = crewOn(store.read(), crews, job.spec);
  if (!runHere || runHere.state === "finished") {
    const said = await startOrTakeOver(root, args, crews, deps, (dir, spec, alone) => startSpecBranch(dir, deps, spec, alone, job), true);
    runHere = crewOn(store.read(), crews, job.spec);
    if (!runHere || runHere.state === "finished") throw Error(said);
  }
  if (runHere.overseer !== owner) throw Error("crew ownership changed");
  startCoordinator(hub, Date.now());
  startResult(hub, job.id, runHere.id, true);
}
