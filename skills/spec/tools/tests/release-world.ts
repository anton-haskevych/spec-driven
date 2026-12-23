import type { TickWorld } from "../commands/crew/tick-world";
import type { BranchPush } from "../plan/docs/branch-push";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { specNode } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs } from "./record-factories";

export const SPEC = "alpha";

// The world a tick reads for one spec on the board, in spec-branch mode.
export function planned(phases: PhaseDoc[], shipAlone: string[] = [], prs: PrDoc[] = [], pushes?: BranchPush[]) {
  const docs = { ...joinedDocs(SPEC, phases, { layout: 5, specBranch: { cutFrom: "base", shipAlone, ...(pushes && { pushes }) } }), ...Object.fromEntries(prs.map((doc) => [prDocPath(SPEC, doc.group), doc])) };
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
  const folder = { name: SPEC, dir: `/specs/${SPEC}` };
  const state = plans.state(folder);
  const world: Partial<TickWorld> = {
    plans, states: new Map([[SPEC, state]]), layouts: new Map([[SPEC, specLayout(state, { cutFrom: "base", shipAlone })]]),
    nodes: new Map([[SPEC, specNode({ spec: folder, status: "active", phases: plans.marks(SPEC) ?? [] })]]),
  };
  // Kept apart: with it, a tick looks up the commits of done tasks in Git.
  const phaseTasks: TickWorld["phaseTasks"] = (spec, phase) => plans.joined(spec)?.phases.find(({ id }) => id === phase)?.tasks;
  return { plans, world, phaseTasks };
}
