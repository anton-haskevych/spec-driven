import { questionsFolder } from "./kinds";
import { readWritablePlan } from "./state-source";
import { openQuestionOn } from "../questions/on-phase";
import { NOTES_LAYOUT, RECORD_LAYOUT } from "../record/layout";
import { recordLayout, type RecordView } from "../record/view";

function eligiblePhase(view: RecordView, spec: string, phase: string) {
  const plan = readWritablePlan(view, spec);
  const row = plan?.phases.find(item => item.id === phase);
  if (!plan || plan.spec.layout < NOTES_LAYOUT || !row?.handoff || row.parks?.length
    || openQuestionOn(plan, phase)) return;
  // A malformed question is omitted from the decoded plan, not resolved.
  const folder = questionsFolder(spec);
  if (view.paths().filter(path => path.startsWith(folder)).length !== (plan.questions?.length ?? 0)) return;
  return { handoff: row.handoff, plan, row };
}

export function joinedHandoffNote(view: RecordView, spec: string, phase: string) {
  return eligiblePhase(view, spec, phase)?.handoff;
}

export function registeredHandoffNote(view: RecordView, spec: string, phase: string, writerPlanVersion: number | undefined) {
  if (writerPlanVersion === undefined || recordLayout(view) !== RECORD_LAYOUT) return;
  const eligible = eligiblePhase(view, spec, phase);
  if (eligible && !eligible.row.deployed && eligible.plan.spec.planVersion === writerPlanVersion) return eligible.handoff;
}
