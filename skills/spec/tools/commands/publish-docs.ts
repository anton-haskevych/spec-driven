import { gitAt } from "../core/git";
import { defaultBranch, systemRunner, type Runner } from "../core/run";
import { pushGate } from "../plan/push-gate";
import { loadSettings } from "../playbook/settings";
import { NO_DEFAULT_BRANCH } from "./push";
import { laneRefusal } from "../pr/load-layout";
import { authorSave } from "../publish/save";

export const PUBLISH_DOCS_USAGE = "publish-docs [<spec-name>]";

export function publishDocsReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner): string {
  if (loadSettings(projectDir).docs !== "main") return "publish-docs: docs: branch — spec docs ride the feature PR; use spec.ts push";
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return `publish-docs: ${NO_DEFAULT_BRANCH}`;
  const lane = laneRefusal(projectDir, runner, "publish-docs");
  if (lane) return lane;

  return authorSave(gitAt(projectDir, runner), runner, branch, "publish-docs", pushGate(projectDir, { runner }), args[0]);
}
