import { resolveSpec } from "../../core/spec-folders";
import { closedWork } from "../../crew/closed-work";
import type { CrewObservation } from "../../crew/deps";
import { endLine, type EndedWorld } from "../../crew/ended-work";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, occupies, type Worker } from "../../crew/rules/crews";
import { ended } from "../../crew/rules/worker-life";
import { knownWorker } from "../../crew/worker-identity";
import { measure } from "../../crew/worker-ports";
import { workerObserver } from "../../crew/worker-observer";
import { readPlansAt } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { describeLiveness } from "../../runtime/liveness";
import { workerWorld } from "./worker-observation";

export const CHECK_USAGE = "crew check <id>";

// `crew check`: whether one worker still runs, and what the next tick would say about it. It changes nothing.

export async function checkWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewObservation, worldOf = (spec: string) => worldFor(root, spec, deps)): Promise<string> {
  const [id, ...extra] = args;
  if (!id || extra.length) return `usage: ${CHECK_USAGE}`;
  const ofProject = crews.store.read().workers.filter(({ project, run }) => project === crews.project && run !== undefined);
  const worker = ofProject.findLast((each) => isSession(each, id) || knownWorker(each).id === id);
  if (!worker) return `crew check: ${id} is no worker of a crew in this project`;
  const say = (line: string) => `crew check: ${line}`;
  const told = (row: Worker) => endLine(row, { world: worldOf(row.spec), root, runner: deps.runner,
    closed: closedWork({ ok: true, value: ofProject.map((each) => each.id === row.id ? row : each) }, []) });
  if (!occupies(worker)) return say(told(worker));
  if (worker.state !== "started") return say(`${worker.title} is starting, and nobody knows yet whether it arrived. Checked again on the next tick`);
  const world = workerWorld(crews, deps);
  const liveness = await workerObserver(world).liveness(worker);
  if (liveness.kind !== "ended") return say(`${worker.title} · ${id} ${describeLiveness(liveness)}. Checked again on the next tick`);
  const now = deps.now().getTime();
  return say(`${told(ended(worker, describeLiveness(liveness), await measure(world, worker), now))} The next tick closes it`);
}

function worldFor(root: string, spec: string, deps: CrewObservation): EndedWorld {
  const plans = readPlansAt(root, deps, deps.now());
  const folder = resolveSpec(root, spec);
  const state = typeof folder === "string" ? undefined : plans.state(folder);
  return { plans, states: new Map(state && [[spec, state]]), layouts: new Map(state && [[spec, specLayout(state, plans.joined(spec)?.spec.specBranch)]]),
    phaseTasks: (name, phase) => plans.joined(name)?.phases.find(({ id }) => id === phase)?.tasks };
}
