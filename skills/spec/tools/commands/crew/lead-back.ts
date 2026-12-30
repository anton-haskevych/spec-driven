import { samePhase } from "../../core/phase-title";
import { scopeOf } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import { crewFor, type ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { resumeStep, strangerRefusal } from "../../crew/rules/takeover";
import { boardSpecOffered, inScope } from "../../crew/scope";
import { loadSpecsAround } from "../../mainline/load-specs";
import { readPlansAt } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { whyNoWorker } from "../../ready/who-runs";
import { ownSessionId } from "../../sessions/own";

// What `launch execute` tells whoever leads the crew that would do this phase: the crew's own start instead of a window that the
// crew can't follow. Undefined: open it.
export function leadBack(crews: ProjectCrews, root: string, deps: Pick<CrewDeps, "env" | "now" | "runner">, spec: string, phase: string): string | undefined {
  const rows = crews.store.read(), run = crewFor(rows, crews, spec);
  if (!run || crews.heldUp !== undefined || strangerRefusal(run, ownSessionId(deps.env) ?? "")) return undefined;
  const id = phaseOfCrew(run, rows, root, deps, spec, phase);
  if (id === undefined) return undefined;
  const whose = `nothing opened. ${spec} ${id} belongs to your crew`;
  return run.state === "paused" ? `${whose}, and this crew is paused. ${resumeStep(run)}` : `${whose}. Next: crew launch execute ${spec} ${id}`;
}

// As the plan names it. Undefined when `crew launch` would refuse it whatever happens, or there is no such phase.
function phaseOfCrew(run: CrewRun, crews: Parameters<typeof scopeOf>[0]["crews"], root: string, deps: Pick<CrewDeps, "now" | "runner">, spec: string, wanted: string): string | undefined {
  const plans = readPlansAt(root, deps, deps.now());
  const node = loadSpecsAround(root, [spec], plans, deps.runner).nodes.get(spec);
  if (!node || !boardSpecOffered(node, run.runner)) return undefined;
  const state = plans.state(node.spec);
  if (!inScope(spec, scopeOf({ run, crews }, new Map([[spec, specLayout(state, node.specBranch)]])))) return undefined;
  const phase = state.phases.find(({ id }) => samePhase(id, wanted));
  return phase && !whyNoWorker(spec, phase, { place: "here", by: "named" }) ? phase.id : undefined;
}
