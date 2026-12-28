import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH, defaultBranch, systemRunner, type Runner } from "../core/run";
import { pushGate } from "../plan/push-gate";
import { loadSettings } from "../playbook/settings";
import { laneRefusal } from "../pr/load-layout";
import { captureDocs } from "../publish/scoped-docs";
import { namedSave } from "../publish/named-save";
import { authorSave, stopped, type SendResult } from "../publish/save";
import { closeRequest } from "./close-check";

export const PUBLISH_DOCS_USAGE = "publish-docs [<spec-name> [--also <path>]…]";

export function prepareDocs(projectDir: string, args: readonly string[], runner: Runner = systemRunner): () => SendResult {
  try {
    const request = args.length ? closeRequest(args, PUBLISH_DOCS_USAGE) : undefined;
    if (typeof request === "string") return () => stopped(request);
    if (loadSettings(projectDir).docs !== "main") return () => stopped("publish-docs: docs: branch — spec docs ride the feature PR; use spec.ts push");
    const main = defaultBranch(projectDir, runner);
    if (!main) return () => stopped("publish-docs: " + NO_DEFAULT_BRANCH);
    const capture = request && captureDocs(projectDir, runner, main, request.spec, request.also);
    return () => {
      const lane = laneRefusal(projectDir, runner, "publish-docs");
      if (lane) return stopped(lane);
      const git = gitAt(capture?.scope.top ?? projectDir, runner);
      const gate = pushGate(projectDir, { runner });
      if (capture) {
        if (defaultBranch(projectDir, runner) !== main || loadSettings(projectDir).docs !== "main") return stopped("publish-docs: destination changed");
        return namedSave(git, capture, gate);
      }
      if (request) {
        const current = git.out(["symbolic-ref", "-q", "HEAD"]);
        if (!current.ok || current.value === "refs/heads/" + main) return stopped("publish-docs: checkout changed");
      }
      return authorSave(git, main, "publish-docs", gate, request?.spec);
    };
  } catch (error) {
    return () => stopped("publish-docs: " + (error instanceof Error ? error.message : "publication unavailable"));
  }
}

export function publishDocsReport(projectDir: string, args: readonly string[], runner?: Runner): string;
export function publishDocsReport(projectDir: string, args: readonly string[], runner: Runner | undefined, refresh: () => Promise<boolean>): Promise<string>;
export function publishDocsReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner, refresh?: () => Promise<boolean>) {
  const publish = prepareDocs(projectDir, args, runner);
  return refresh ? refresh().then(() => publish().report) : publish().report;
}
