import { isDeepStrictEqual } from "node:util";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import { guardedSpec, guardProblem } from "../docs/release-checks";
import { questionDocPath, specDocPath } from "../kinds";
import { docPatch, newGroupOps, phaseOps } from "../ops/change";
import type { JoinedPlan } from "../state-source";
import type { Plans } from "./transfer";

function questionOps(before: JoinedPlan, after: JoinedPlan): RecordOp[] {
  const name = before.spec.name;
  const questions = new Map(after.questions?.map(q => [q.id, q]));
  const ops: RecordOp[] = [];
  for (const old of before.questions ?? []) {
    const next = questions.get(old.id);
    const path = questionDocPath(name, old.id);
    if (!next) ops.push({ op: "delete", path });
    else if (!isDeepStrictEqual(old, next)) ops.push({ op: "update", path, patch: docPatch(old, next) });
    questions.delete(old.id);
  }
  for (const doc of questions.values()) ops.push({ op: "create", path: questionDocPath(name, doc.id), doc });
  return ops;
}

// Of the plans on the board. One that stays as it is gets nothing. `receipt`: which revision it was.
export function revisionOps(view: RecordView, before: Plans, after: Plans, receipt: string): RecordOp[] {
  return [...before].flatMap(([name, plan]) => {
    const next = after.get(name)!;
    if (isDeepStrictEqual(plan, next)) return [];
    const spec = guardedSpec({ ...next.spec, planVersion: plan.spec.planVersion + 1, lastRevision: receipt }, next.phases, plan.phases);
    const unguarded = guardProblem(plan.spec, spec);
    if (unguarded) throw Error(unguarded);
    return [{ op: "update", path: specDocPath(name), patch: docPatch(plan.spec, spec) } satisfies RecordOp,
      ...phaseOps(name, plan.phases, next.phases), ...newGroupOps(view, plan, next.phases), ...questionOps(plan, next)];
  });
}
