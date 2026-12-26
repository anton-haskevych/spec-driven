import { UPKEEP_SUBJECT } from "../record/event-rules";
import { planWrites, type RecordOp } from "../record/plan-writes";
import { viewWith, type RecordView } from "../record/view";
import type { JoinPlan } from "./join";
import { validateRecordDoc } from "./kinds";
import { JOIN_MAX_OPS, newSpecPlan } from "./new-spec";
import type { Stayed } from "./upkeep-choices";

export function upkeepBatch(view: RecordView, joins: readonly JoinPlan[], limit = JOIN_MAX_OPS) {
  const ops: RecordOp[] = [], joined: string[] = [], stayed: Stayed[] = [];
  for (const plan of joins) {
    const spec = plan.spec.name;
    const edit = newSpecPlan(plan, "upkeep")(view);
    if ("unchanged" in edit) continue;
    if ("refused" in edit) {
      stayed.push({ spec, reason: edit.refused });
      continue;
    }
    if (ops.length + edit.ops.length > limit) {
      stayed.push({ spec, reason: edit.ops.length > limit ? "plan exceeds the operation limit" : "next batch" });
      continue;
    }
    const checked = planWrites(view, edit.ops, validateRecordDoc, [], limit);
    if (checked.kind !== "planned") {
      stayed.push({ spec, reason: checked.kind === "invalid" ? "invalid board documents" : "conflicting board documents" });
      continue;
    }
    view = viewWith(view, checked.changes);
    ops.push(...edit.ops);
    joined.push(spec);
  }
  return { ops, joined, stayed, message: UPKEEP_SUBJECT };
}
