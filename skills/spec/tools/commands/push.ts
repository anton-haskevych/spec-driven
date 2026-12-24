import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH, defaultBranch, systemRunner, type Runner } from "../core/run";
import { laneRefusal } from "../pr/load-layout";
import { authorSave } from "../publish/save";
import { sharedBranchSpec } from "../trees/naming";
import { pushGate, sitsOn } from "../plan/push-gate";
import type { PhaseDeps } from "../plan/phase-writer";
import { readLocalPlans } from "../plan/read-plans";
import { pushRecorder, type PushRecorder } from "../plan/record-push";
import { recordWorld } from "../plan/record-send";
import type { PushWatch } from "../publish/push-watch";
import { systemPhaseDeps } from "./phase/context";

export const PUSH_USAGE = "push";

export function pushReport(projectDir: string, _args: readonly string[], runner: Runner = systemRunner, watch?: PushWatch, env = process.env): string {
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return "push: " + NO_DEFAULT_BRANCH;
  return laneRefusal(projectDir, runner, "push") ?? authorSave(gitAt(projectDir, runner), branch, "push", pushGate(projectDir, { runner, env }, { fix: true }), undefined, watch);
}

export async function pushCommand(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const recorder = sitterRecorder(projectDir, deps);
  const report = pushReport(projectDir, args, deps.runner, recorder?.watch, deps.env);
  await recorder?.send();
  return report;
}

// Only the folder that holds the final PR's claim speaks for its worker. Any other push onto the branch stays
// unexplained, and a release asks about it.
function sitterRecorder(projectDir: string, deps: PhaseDeps): PushRecorder | undefined {
  const head = gitAt(projectDir, deps.runner).out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const spec = head.ok ? sharedBranchSpec(head.value) : undefined;
  if (!head.ok || spec === undefined) return undefined;
  const doc = readLocalPlans(projectDir, deps, deps.now()).joined(spec)?.spec;
  if (doc?.specBranch && sitsOn(projectDir, doc, head.value)) return pushRecorder(recordWorld(projectDir, deps), { spec, cutFrom: doc.specBranch.cutFrom, by: "sitter" });
  return undefined;
}
