import { gitAt } from "../core/git";
import { defaultBranch, systemRunner, type Runner } from "../core/run";
import { pushBranch, pushResult } from "../publish/push";
import { remoteLine } from "../publish/render";
import { laneRefusal } from "../pr/load-layout";
import { authorSave } from "../publish/save";
import { syncBeforePush } from "./sync-main";

export const PUSH_USAGE = "push";
export const NO_DEFAULT_BRANCH = "can't tell the default branch (no origin/HEAD, no gh) — nothing pushed";

export function pushReport(projectDir: string, _args: readonly string[], runner: Runner = systemRunner): string {
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return "push: " + NO_DEFAULT_BRANCH;
  return laneRefusal(projectDir, runner, "push") ?? authorSave(gitAt(projectDir, runner), runner, branch, "push");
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
