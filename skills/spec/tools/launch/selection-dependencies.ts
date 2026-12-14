import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { phaseNeeds, readySet } from "../ready/ready-set";
import { launchLayout } from "./published";
import type { ManagedLaunchInput as Route } from "./routing";

export function dependencies(inputs: RuntimeBoardInputs, route: Route) {
  const [, spec, phase] = route.request.args;
  if (!spec || !phase || inputs.plans.pending) return;
  const published = inputs.states.get(spec);
  const node = inputs.nodes.get(spec);
  const local = launchLayout(route.assignment.path, inputs.plans, spec, phase);
  if (!published || !node || !local.ok) return;
  const requirements = (state: typeof published) => {
    const index = state.phases.findIndex(item => item.id === phase);
    const selected = state.phases[index];
    if (!selected || !readySet(state, inputs.nodes).ready.includes(selected)) return;
    return { needs: phaseNeeds(state, selected, index), needsDeployed: selected.edges.needsDeployed,
      sameFilesAs: selected.edges.sameFilesAs };
  };
  const expected = requirements(published);
  if (!expected || !isDeepStrictEqual(expected, requirements(local.value.state))) return;
  const parents = node.relations.filter(link => link.type === "needs")
    .map(link => link.target + (link.phases ? "#" + link.phases : ""));
  return { ...expected, parents };
}
