import type { RecordOp } from "../record/plan-writes";
import { planWrites } from "../record/plan-writes";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord, type RecordPlan, type StoreWrite } from "../record/write";
import { validateRecordDoc } from "./kinds";
import { failureOf, PLAN_OPS } from "./pr-sync-send";

// What a write of many specs left undone.
export interface Unwritten {
  // Nothing was written.
  why?: string;
  // The board doesn't take these. Without `why` the others are there.
  refused: ReadonlyMap<string, string>;
  // Nothing is wrong with these. The next write can have them.
  later: ReadonlyMap<string, string>;
}

type Left = Record<"refused" | "later", Map<string, string>>;
export const nothingLeft = (): Left => ({ refused: new Map(), later: new Map() });

const NO_ROOM = "more changes than one write takes";

// One write for all of them. The board turns a write down as a whole, so what it wouldn't take of one spec is left out before.
export async function writeSpecs(port: RecordPort, specs: readonly string[], planOf: (spec: string) => RecordPlan): Promise<Unwritten> {
  if (!specs.length) return nothingLeft();
  const left = nothingLeft(), written = new Set<string>();
  const result = await writeRecord(port, (view) => {
    for (const each of [left.refused, left.later, written]) each.clear();
    const fits = roomFor(view, left), messages: string[] = [];
    const ops = specs.flatMap((spec) => {
      const planned = planOf(spec)(view);
      if ("refused" in planned) (planned.waits ? left.later : left.refused).set(spec, planned.refused);
      if (!("ops" in planned) || !fits(spec, planned.ops)) return [];
      messages.push(planned.message ?? spec);
      written.add(spec);
      return planned.ops;
    });
    return ops.length ? { ops, message: messages.length === 1 ? messages[0]! : `record: what GitHub shows about ${messages.length} specs` } : { unchanged: true };
  }, { snapshot: true, validate: validateRecordDoc, maxOps: PLAN_OPS });
  return unwritten(result, written, left);
}

// A write that failed as a whole failed for each spec in it. Not when origin was silent or something has to come first.
export function unwritten(result: StoreWrite, written: Iterable<string>, { refused, later }: Left): Unwritten {
  const why = failureOf(result);
  if (why === undefined) return { refused, later };
  const isPassing = result.kind === "offline" || (result.kind === "refused" && result.waits);
  return { why, later, refused: isPassing ? refused : new Map([...refused, ...[...written].map((spec) => [spec, why] as const)]) };
}

// The same for a plan that is made for all specs at once.
export function withoutRefused(plan: RecordPlan, left: Left, written = new Set<string>()): RecordPlan {
  return (view) => {
    for (const each of [left.refused, left.later, written]) each.clear();
    const planned = plan(view);
    if (!("ops" in planned)) return planned;
    const fits = roomFor(view, left);
    const ops = [...Map.groupBy(planned.ops, ({ path }) => path.split("/")[1] ?? path)].flatMap(([spec, own]) => {
      if (!fits(spec, own)) return [];
      written.add(spec);
      return own;
    });
    return ops.length ? { ...planned, ops } : { unchanged: true };
  };
}

function roomFor(view: RecordView, left: Left) {
  let taken = 0;
  return (spec: string, ops: readonly RecordOp[]): boolean => {
    const planned = planWrites(view, ops, validateRecordDoc, [], PLAN_OPS);
    const why = planned.kind === "planned" ? undefined : failureOf(planned);
    if (why) left.refused.set(spec, why);
    else if (taken + ops.length > PLAN_OPS) left.later.set(spec, NO_ROOM);
    if (why || left.later.has(spec)) return false;
    taken += ops.length;
    return true;
  };
}
