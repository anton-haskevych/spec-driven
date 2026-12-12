import type { RecordView } from "../record/view";
import { planShapeOf } from "./plan-diff";
import { noticePlanChange, planMemoryForSession } from "./plan-version";
import { appendNotice, type PhaseDeps, type PhaseOutcome } from "./phase-writer";
import { readLocalPlans } from "./read-plans";
import { recordWorld, type RecordWorld } from "./record-send";
import { readJoinedPlan, type JoinedPlan } from "./state-source";
import { upgradeIfBehind } from "./upgrade-send";

// A write is diffed against the record its plan last ran on, before its own change: a session is never told
// about what it just did. A landed write then remembers the tip it made, which its push left in the
// tracking ref, so no second fetch.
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
  const upgraded = await upgradeIfBehind(world, projectDir, joined, deps.runner);
  if (!memory) return withLines(await write(world), upgraded);
  let tip: RecordView | undefined;
  const outcome = withLines(await write({ ...world, watch: (view) => (tip = view) }), upgraded);
  const before = (tip && readJoinedPlan(tip, spec)) ?? joined;
  const notice = noticePlanChange(memory, spec, planShapeOf(before));
  if (outcome.kind === "landed") {
    const after = readLocalPlans(projectDir, deps, deps.now()).joined(spec);
    if (after) memory.show(spec, planShapeOf(after));
  }
  return notice ? appendNotice(outcome, notice) : outcome;
}

function withLines(outcome: PhaseOutcome, lines: readonly string[]): PhaseOutcome {
  if (lines.length === 0) return outcome;
  const notice = [...lines, ...(outcome.notice ? [outcome.notice] : [])].join("\n");
  return { ...outcome, notice };
}
