import { approvalTask, type GateKind } from "../core/gate";
import type { PhaseState } from "../core/spec-state";
import { entryTasks } from "../plan/entry-tasks";
import type { JoinedPlan } from "../plan/state-source";
import { approvalOf } from "../questions/gate";
import { passedGates } from "./rules/cloud-question";

export function startApproval(plan: JoinedPlan | undefined, phase: PhaseState, passes: (kind: GateKind) => boolean) {
  const doc = plan?.phases.find(p => p.id === phase.id);
  const kind = doc?.gate ?? phase.gate;
  const tasks = doc?.tasks ?? entryTasks(phase.entry ?? "").map((t, i) => ({ ...t, id: phase.id + "." + (i + 1) }));
  const gates = kind === "design" ? tasks.filter(approvalTask) : tasks;
  const { waits } = passedGates(gates, {
    passesItself: !!kind && passes(kind),
    isApproved: task => !!plan && !!approvalOf(plan, phase.id, task),
  });
  return waits && "approval required for " + waits.id;
}
