import { writeRecord, type RecordPlan } from "../record/write";
import { stampedBy } from "../sessions/facts";
import { validateRecordDoc } from "./kinds";
import type { PhaseDeps } from "./phase-writer";
import { failureOf } from "./pr-sync-send";
import { recordWorld } from "./record-send";

// Straight to origin, never through the queue: a request only counts where everyone sees it. The reason when it didn't land.
export async function writeRelease(projectDir: string, deps: PhaseDeps, plan: RecordPlan): Promise<string | undefined> {
  const { git, port, identityProblem, boardSession } = recordWorld(projectDir, deps);
  if (!port || identityProblem) return identityProblem ?? "this repo has no origin";
  return failureOf(await writeRecord(port, stampedBy(git, deps.env, projectDir, deps.now())(plan), { validate: validateRecordDoc, boardSession }));
}
