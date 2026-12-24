import { crewId } from "../runtime/identity";
import type { PhaseDeps, PhaseOutcome } from "./phase-writer";
import { recordWorld, type RecordWorld } from "./record-send";
import type { JoinedPlan } from "./state-source";
import { openSessions } from "../sessions/open-sessions";
import { upgradeIfBehind } from "./upgrade-send";

// What a session has to know about the board before its own change: that the spec was brought to a newer layout, and which
// of its earlier changes were not kept.
export async function withWriteNotice(projectDir: string, joined: JoinedPlan, deps: PhaseDeps, write: (world: RecordWorld) => PhaseOutcome | Promise<PhaseOutcome>): Promise<PhaseOutcome> {
  const world = recordWorld(projectDir, deps);
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  const lines = [...await upgradeIfBehind(world, projectDir, joined, deps.runner), ...world.changes?.notKept(world.actor && crewId(world.actor.ref), openSessions(deps), true) ?? []];
  const outcome = await write(world);
  return lines.length ? { ...outcome, notice: [...lines, ...(outcome.notice ? [outcome.notice] : [])].join("\n") } : outcome;
}
