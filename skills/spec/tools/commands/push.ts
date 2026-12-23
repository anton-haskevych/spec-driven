import { gitAt } from "../core/git";
import { defaultBranch, systemRunner, type Runner } from "../core/run";
import { pushBranch, pushResult } from "../publish/push";
import { remoteLine } from "../publish/render";
import { laneRefusal } from "../pr/load-layout";
import { authorSave } from "../publish/save";
import { syncBeforePush } from "./sync-main";
import { prClaimGroup } from "../claims/pr-claim";
import { systemClaimsHere } from "../context/claims-here";
import { DEFAULT_PR_GROUP, deliveryBranch } from "../plan/docs/pr-doc";
import type { PhaseDeps } from "../plan/phase-writer";
import { readLocalPlans } from "../plan/read-plans";
import { pushRecorder, type PushRecorder } from "../plan/record-push";
import { recordWorld } from "../plan/record-send";
import type { PushWatch } from "../publish/push-watch";
import { systemPhaseDeps } from "./phase/context";

export const PUSH_USAGE = "push";
export const NO_DEFAULT_BRANCH = "can't tell the default branch (no origin/HEAD, no gh) — nothing pushed";

export function pushReport(projectDir: string, _args: readonly string[], runner: Runner = systemRunner, watch?: PushWatch): string {
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return "push: " + NO_DEFAULT_BRANCH;
  return laneRefusal(projectDir, runner, "push") ?? authorSave(gitAt(projectDir, runner), runner, branch, "push", undefined, watch);
}

export async function pushCommand(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const recorder = sitterRecorder(projectDir, deps);
  const report = pushReport(projectDir, args, deps.runner, recorder?.watch);
  return [report, await recorder?.send()].filter(Boolean).join("\n");
}

// Only the folder that holds the final PR's claim speaks for its worker. Any other push onto the branch stays
// unexplained, and a release asks about it.
function sitterRecorder(projectDir: string, deps: PhaseDeps): PushRecorder | undefined {
  const claims = systemClaimsHere(projectDir).filter(({ phase }) => prClaimGroup(phase)?.toLowerCase() === DEFAULT_PR_GROUP);
  if (claims.length === 0) return undefined;
  const plans = readLocalPlans(projectDir, deps, deps.now());
  const head = gitAt(projectDir, deps.runner).out(["symbolic-ref", "--short", "-q", "HEAD"]);
  for (const { spec } of claims) {
    const cut = plans.joined(spec)?.spec.specBranch;
    if (cut && head.ok && deliveryBranch(spec, cut) === head.value) return pushRecorder(recordWorld(projectDir, deps), { spec, cutFrom: cut.cutFrom, by: "sitter" });
  }
  return undefined;
}

export function standardPush(projectDir: string, runner: Runner, beforePush?: () => string | undefined) {
  const stopped = (report: string) => ({ report, pushed: false });
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return stopped("push: " + NO_DEFAULT_BRANCH);
  const lane = laneRefusal(projectDir, runner, "push");
  if (lane) return stopped(lane);
  const git = gitAt(projectDir, runner);
  const changed = beforePush?.();
  if (changed) return stopped("push: " + changed);
  const synced = syncBeforePush(git, branch, "push");
  if (synced.stop) return stopped(synced.lines.join("\n"));
  const pushed = pushResult(pushBranch(git, { defaultBranch: branch }, { beforePush }));
  const report = [...synced.lines, pushed.ok ? remoteLine(pushed.value, branch) : `push: ${pushed.reason}`].join("\n");
  return { report, pushed: pushed.ok };
}
