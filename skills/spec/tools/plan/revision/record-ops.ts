import { isDeepStrictEqual } from "node:util";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import { guardedSpec, guardProblem } from "../docs/release-checks";
import { questionDocPath, specDocPath } from "../kinds";
import { docPatch, newGroupOps, phaseOps } from "../ops/change";
import type { JoinedPlan } from "../state-source";
import type { Revision } from "./preview";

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

export function changes(view: RecordView, revision: Revision, key: string) {
  const ops: RecordOp[] = [];
  for (const { plan, source } of revision.inputs) {
    if (source !== "board") continue;
    const name = plan.spec.name;
    const next = revision.after.get(name)!;
    if (isDeepStrictEqual(plan, next)) throw Error("No change to " + name);
    const spec = guardedSpec({ ...next.spec, planVersion: plan.spec.planVersion + 1, lastRevision: key }, next.phases, plan.phases);
    const unguarded = guardProblem(plan.spec, spec);
    if (unguarded) throw Error(unguarded);
    ops.push({ op: "update", path: specDocPath(name), patch: docPatch(plan.spec, spec) },
      ...phaseOps(name, plan.phases, next.phases), ...newGroupOps(view, plan, next.phases), ...questionOps(plan, next));
  }
  return ops;
}
