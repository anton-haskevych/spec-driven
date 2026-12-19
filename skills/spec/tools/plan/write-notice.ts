import { listOutbox } from "../record/outbox";
import { scopedLegacyWriter } from "../workspaces/coordination";
import { RECORD_LAYOUT } from "../record/layout";
import { readRecordSnapshot, type RecordView } from "../record/view";
import { planShapeOf } from "./plan-diff";
import { noticePlanChange, planMemoryForSession } from "./plan-version";
import { appendNotice, type PhaseDeps, type PhaseOutcome } from "./phase-writer";
import { recordWorld, type RecordWorld } from "./record-send";
import { readJoinedPlan, readWritablePlan, type JoinedPlan } from "./state-source";
import { upgradeIfBehind } from "./upgrade-send";

// A write is diffed against the record its plan last ran on, before its own change: a session is never told
// about what it just did. Remember only the landed commit. Another session can already have moved
// the tracking ref or queued a change that this writer has never seen.
export async function withPlanNotice(
  projectDir: string,
  spec: string,
  joined: JoinedPlan,
  deps: PhaseDeps,
  write: (world: RecordWorld) => PhaseOutcome | Promise<PhaseOutcome>,
): Promise<PhaseOutcome> {
  const world = recordWorld(projectDir, deps);
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  const memory = deps.boardSession ? planMemoryForSession(deps.boardSession.own, deps.memoryDir) : deps.memory;
  if (joined.spec.layout < RECORD_LAYOUT && scopedLegacyWriter()?.startsWith("edit:"))
    return { kind: "refused", reason: "plan layout changed before edit" };
  const upgraded = await upgradeIfBehind(world, projectDir, joined, deps.runner);
  if (world.outbox && scopedLegacyWriter()?.startsWith("edit:") && listOutbox(world.outbox).length)
    return { kind: "refused", reason: "queued changes arrived before the scoped edit" };
  if (!memory) return withLines(await write(world), upgraded);
  let tip: RecordView | undefined;
  let landedSha: string | undefined;
  const outcome = withLines(await write({
    ...world,
    watch: (view) => (tip = view),
    onIntentLanded: (sha) => (landedSha = sha),
  }), upgraded);
  const before = (tip && readJoinedPlan(tip, spec)) ?? joined;
  const notice = noticePlanChange(memory, spec, planShapeOf(before));
  if (outcome.kind === "landed" && world.port && landedSha) {
    const snapshot = readRecordSnapshot(world.port, landedSha);
    const after = snapshot.ok && readWritablePlan(snapshot.value, spec);
    if (after) memory.show(spec, planShapeOf(after));
  }
  return notice ? appendNotice(outcome, notice) : outcome;
}

function withLines(outcome: PhaseOutcome, lines: readonly string[]): PhaseOutcome {
  if (lines.length === 0) return outcome;
  const notice = [...lines, ...(outcome.notice ? [outcome.notice] : [])].join("\n");
  return { ...outcome, notice };
}
