import { scopedLegacyWriter } from "../workspaces/coordination";
import { RECORD_LAYOUT } from "../record/layout";
import type { RecordView } from "../record/view";
import { crewId } from "../runtime/identity";
import { planShapeOf } from "./plan-diff";
import { noticePlanChange } from "./plan-version";
import { appendNotice, type PhaseDeps, type PhaseOutcome } from "./phase-writer";
import { recordWorld, type RecordWorld } from "./record-send";
import { readJoinedPlan, readWritablePlan, type JoinedPlan } from "./state-source";
import { upgradeIfBehind } from "./upgrade-send";

// A write is diffed against what its plan ran on, before its own change: a session is never told about what it just did.
export async function withPlanNotice(
  projectDir: string,
  spec: string,
  joined: JoinedPlan,
  deps: PhaseDeps,
  write: (world: RecordWorld) => PhaseOutcome | Promise<PhaseOutcome>,
): Promise<PhaseOutcome> {
  const world = recordWorld(projectDir, deps);
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  const { memory } = deps;
  if (joined.spec.layout < RECORD_LAYOUT && scopedLegacyWriter()?.startsWith("edit:"))
    return { kind: "refused", reason: "plan layout changed before edit" };
  const lines = [...await upgradeIfBehind(world, projectDir, joined, deps.runner), ...world.changes?.notKept(world.actor && crewId(world.actor.ref), true) ?? []];
  let seen: RecordView | undefined, saved: RecordView | undefined;
  const outcome = withLines(await write({ ...world, watch: (view) => (seen = view), onSaved: (view) => (saved = view) }), lines);
  if (!memory) return outcome;
  const notice = noticePlanChange(memory, spec, planShapeOf((seen && readJoinedPlan(seen, spec)) ?? joined));
  const after = saved && readWritablePlan(saved, spec);
  if (after) memory.show(spec, planShapeOf(after));
  return notice ? appendNotice(outcome, notice) : outcome;
}

function withLines(outcome: PhaseOutcome, lines: readonly string[]): PhaseOutcome {
  if (lines.length === 0) return outcome;
  const notice = [...lines, ...(outcome.notice ? [outcome.notice] : [])].join("\n");
  return { ...outcome, notice };
}
