import { HANDS_OFF, isOffLimits } from "../core/off-limits";
import { gitAt } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { pushGate } from "../plan/push-gate";
import { loadSettings } from "../playbook/settings";
import { laneRefusal } from "../pr/load-layout";
import { captureDocs } from "../publish/scoped-docs";
import { queueDocuments } from "../publish/doc-queue";
import { inMainFolder } from "../workspaces/main-folder-turn";
import { requireValue } from "../publish/save-scope";
import { ownSessionId } from "../sessions/own";
import { wakeDocuments } from "../sync/start-documents";
import { authorSave, stopped, type SendResult } from "../publish/save";
import { closeRequest } from "./close-check";

export const PUBLISH_DOCS_USAGE = "publish-docs [<spec-name> [--also <path>]…]";

export function prepareDocs(projectDir: string, args: readonly string[], runner: Runner = systemRunner, session = ownSessionId(process.env)): (() => SendResult) & { named?: boolean } {
  try {
    const request = args.length ? closeRequest(args, PUBLISH_DOCS_USAGE) : undefined;
    if (typeof request === "string") return () => stopped(request);
    if (loadSettings(projectDir, runner).docs !== "main") return () => stopped("publish-docs: docs: branch — spec docs ride the feature PR; use spec.ts push");
    const main = defaultBranch(projectDir, runner);
    if (!main) return () => stopped("publish-docs: " + NO_DEFAULT_BRANCH);
    const capture = request && captureDocs(projectDir, runner, main, request.spec, request.also);
    const publish = (): SendResult => {
      const lane = laneRefusal(projectDir, runner, "publish-docs");
      if (lane) return stopped(lane);
      const git = gitAt(capture?.scope.top ?? projectDir, runner);
      if (capture) {
        if (isOffLimits(projectDir,runner)) return stopped(HANDS_OFF);
        if (defaultBranch(projectDir, runner) !== main || loadSettings(projectDir, runner).docs !== "main") return stopped("publish-docs: destination changed");
        try {
          const queued = requireValue(inMainFolder(capture.scope.common, () => queueDocuments(git, capture, session ?? "")));
          if (queued.empty) return { kind:"sent",report:"No new documents to publish for " + capture.scope.spec + "." };
          wakeDocuments(queued.project);
          if (queued.held) return stopped(queued.held);
          return { kind: "sent", report: capture.scope.spec + " saved on this computer. Publishing continues." };
        } catch (error) { return stopped("publish-docs: " + String(error)); }
      }
      if (request) {
        const current = git.out(["symbolic-ref", "-q", "HEAD"]);
        if (!current.ok || current.value === "refs/heads/" + main) return stopped("publish-docs: checkout changed");
      }
      return authorSave(git, main, "publish-docs", pushGate(projectDir,{runner}), request?.spec);
    };
    return Object.assign(publish, { named: !!capture });
  } catch (error) {
    return () => stopped("publish-docs: " + (error instanceof Error ? error.message : "publication unavailable"));
  }
}

export function publishDocsReport(projectDir: string, args: readonly string[], runner?: Runner): string;
export function publishDocsReport(projectDir: string, args: readonly string[], runner: Runner | undefined, refresh: () => Promise<boolean>, session?: string): Promise<string>;
export function publishDocsReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner, refresh?: () => Promise<boolean>, session?: string) {
  const publish = prepareDocs(projectDir, args, runner, session);
  if (!refresh) return publish().report;
  return publish.named ? Promise.resolve(publish().report) : refresh().then(() => publish().report);
}
