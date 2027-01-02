import type { RecordOp } from "../record/plan-writes";
import { planWrites } from "../record/plan-writes";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord, type RecordPlan } from "../record/write";
import { validateRecordDoc } from "./kinds";
import { failureOf, PLAN_OPS } from "./pr-sync-send";

// What a write of many specs left undone.
export interface Unwritten {
  // Nothing was written.
  why?: string;
  // These were left out, and the others are there.
  specs: ReadonlyMap<string, string>;
}

const NO_ROOM = "more changes than one write takes";

// One write for all of them. The board turns a write down as a whole, so what it wouldn't take of one spec is left out before.
export async function writeSpecs(port: RecordPort, specs: readonly string[], planOf: (spec: string) => RecordPlan): Promise<Unwritten> {
  if (!specs.length) return { specs: new Map() };
  const left = new Map<string, string>();
  const result = await writeRecord(port, (view) => {
    left.clear();
    const fits = roomFor(view, left), messages: string[] = [];
    const ops = specs.flatMap((spec) => {
      const planned = planOf(spec)(view);
      if ("refused" in planned) left.set(spec, planned.refused);
      if (!("ops" in planned) || !fits(spec, planned.ops)) return [];
      messages.push(planned.message ?? spec);
      return planned.ops;
    });
    return ops.length ? { ops, message: messages.length === 1 ? messages[0]! : `record: what GitHub shows about ${messages.length} specs` } : { unchanged: true };
  }, { snapshot: true, validate: validateRecordDoc, maxOps: PLAN_OPS });
  const why = failureOf(result);
  return { ...(why && { why }), specs: left };
}

// The same for a plan that is made for all specs at once.
export function withoutRefused(plan: RecordPlan, left: Map<string, string>): RecordPlan {
  return (view) => {
    left.clear();
    const planned = plan(view);
    if (!("ops" in planned)) return planned;
    const fits = roomFor(view, left);
    const ops = [...Map.groupBy(planned.ops, ({ path }) => path.split("/")[1] ?? path)].flatMap(([spec, own]) => fits(spec, own) ? own : []);
    return ops.length ? { ...planned, ops } : { unchanged: true };
  };
}

function roomFor(view: RecordView, left: Map<string, string>) {
  let taken = 0;
  return (spec: string, ops: readonly RecordOp[]): boolean => {
    const planned = planWrites(view, ops, validateRecordDoc, [], PLAN_OPS);
    const why = planned.kind === "planned" ? undefined : failureOf(planned);
    if (why ?? (taken + ops.length > PLAN_OPS ? NO_ROOM : undefined)) {
      left.set(spec, why ?? NO_ROOM);
      return false;
    }
    taken += ops.length;
    return true;
  };
}
