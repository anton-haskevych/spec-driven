import { gitAt } from "../../core/git";
import { landOnMain, type MainEditPlan } from "../../core/land-on-main";
import { defaultBranch, type Runner } from "../../core/run";
import { loadSettings, type MergeMethod, type ProjectSettings } from "../../playbook/settings";
import { babysitLogger } from "../babysit/log";
import { waitStep } from "../babysit/wait-step";
import type { PrView } from "../checks/types";
import { withUnlistedRuns } from "../checks/unlisted-runs";
import { externalMatcher } from "../checks/verdict";
import { ghClient, type GhClient } from "../gh";
import { resolvePr, specOfTarget } from "../resolve";
import { ghWrites } from "./gh-writes";
import { withMergeLine, type MergeRecord } from "./merge-line";
import { plansOnDemandAt, type SpecPlans } from "../../plan/read-plans";
import type { PrObserved } from "../../plan/pr-sync";
import { recordPr } from "../../plan/pr-sync-send";
import type { Env } from "../../core/env";
import type { CommittedDocs } from "../../core/spec-docs";

export interface MergeRequest {
  target: readonly string[];
  now: boolean;
  method?: MergeMethod;
}

export interface MergeDeps {
  runner: Runner;
  now: () => Date;
  env?: Env;
  // Why a requested release doesn't let this PR merge as it is now.
  unsealed?: (spec: string, pr: { branch: string; number: number; head: string }) => string | undefined;
  // Why the session that asks may not merge this PR.
  forbidden?: (pr: { branch: string; now: boolean }) => string | undefined;
}

interface Merged {
  view: PrView;
  sha: string;
  method?: MergeMethod;
}

const SHORT_SHA = 7;
const NO_METHOD = "pr merge: pr.merge is not set; pass --method or set it in docs/specs/_playbook/settings.md";

export async function mergePr(projectDir: string, request: MergeRequest, deps: MergeDeps): Promise<string> {
  const plans = plansOnDemandAt(projectDir, deps, deps.now());
  const gh = ghClient(projectDir, deps.runner);
  const resolved = resolvePr(gh, projectDir, request.target, plans);
  if (!resolved.ok) return `pr merge: ${resolved.reason}`;
  const { view } = resolved.value;
  const settings = loadSettings(projectDir);
  const method = request.method ?? settings.pr.merge;

  if (view.state === "MERGED") {
    if (!view.mergeCommit) return `pr merge: #${view.number} is merged but GitHub gave no merge commit`;
    return recordMerge(projectDir, request, deps, plans, { view, sha: view.mergeCommit, ...(method ? { method } : {}) });
  }
  if (view.state === "CLOSED") return `pr merge: #${view.number} is closed, not merged`;
  const forbidden = deps.forbidden?.({ branch: view.headRefName, now: request.now });
  if (forbidden) return `pr merge: ${forbidden}`;
  const blocker = request.now ? undefined : notGreen(gh, view, settings, deps.now());
  if (blocker) return `pr merge: not green — ${blocker}`;
  if (!method) return NO_METHOD;
  const spec = specOfTarget(request.target, view);
  const unsealed = spec && deps.unsealed?.(spec, { branch: view.headRefName, number: view.number, head: view.headRefOid });
  if (unsealed) return `pr merge: ${unsealed}`;

  const merged = ghWrites(projectDir, deps.runner).merge(view.number, method, view.headRefOid);
  if (!merged.merged) return `pr merge: ${merged.status ? `GitHub refused (${merged.status}) — ` : ""}${merged.message}`;
  babysitLogger(gitAt(projectDir, deps.runner), deps.now)(view.number, { event: "merged", sha: short(merged.sha), detail: `${method} · ${short(merged.sha)}` });
  return recordMerge(projectDir, request, deps, plans, { view, sha: merged.sha, method });
}

// The same reading pr wait settles on, so "green" means one thing everywhere.
function notGreen(gh: GhClient, view: PrView, settings: ProjectSettings, now: Date): string | undefined {
  const isExternal = externalMatcher(settings.checks.external);
  const step = waitStep(withUnlistedRuns(view, isExternal, gh.commitRuns), { isExternal, startedMs: now.getTime() }, now.getTime());
  if (!("settle" in step)) return step.waiting;
  return step.settle.event === "green" ? undefined : (step.settle.detail ?? step.settle.event);
}

async function recordMerge(projectDir: string, request: MergeRequest, deps: MergeDeps, plans: SpecPlans, merged: Merged): Promise<string> {
  const { view, sha, method } = merged;
  const result = `Merged: #${view.number} · ${method ? `${method} · ` : ""}${short(sha)}`;
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return `${result}\npr merge: merged; merge line not landed — no default branch`;
  const spec = specOfTarget(request.target, view);
  if (!spec) return `${result}\npr merge: merged; merge line not landed — ${view.headRefName} names no spec`;

  const record: MergeRecord = { pr: view.number, date: localDate(deps.now()), sha, ...(method ? { method } : {}) };
  const joined = plans.joined(spec);
  if (joined) return [result, ...(await recordPr(projectDir, joined, mergedSeen(view, record, view.closedAt ?? deps.now().toISOString()), "pr merge", { runner: deps.runner, env: deps.env ?? {}, now: deps.now }))].join("\n");
  const landing = await landOnMain(gitAt(projectDir, deps.runner), branch, (docs) => mergeLineEdit(docs, branch, spec, record));
  return landing.kind === "landed" || landing.kind === "unchanged" ? result : `${result}\npr merge: merged; merge line not landed — ${landing.reason}`;
}

function mergedSeen(view: PrView, { date, sha, method }: MergeRecord, endedAt: string): PrObserved {
  return { endedAt, number: view.number, branch: view.headRefName, base: view.baseRefName, ...(view.fork ? { fork: true } : {}), state: "merged", headRefOid: view.headRefOid, mergedAt: date, mergedSha: sha, ...(method ? { method } : {}) };
}

function mergeLineEdit(docs: CommittedDocs, branch: string, spec: string, record: MergeRecord): MainEditPlan<number> {
  const [folder, ...others] = docs.named(spec);
  if (!folder) return { kind: "refused", reason: `no spec named ${spec} on origin/${branch}` };
  if (others.length > 0) return { kind: "refused", reason: `${others.length + 1} specs are named ${spec} on origin/${branch}` };
  const file = `${folder.path}/pr-opening.md`;
  const text = folder.read("pr-opening.md");
  if (text === undefined) return { kind: "refused", reason: `${spec} has no pr-opening.md on origin/${branch}` };
  const edit = withMergeLine(text, record);
  return edit.kind === "write" ? { ...edit, file, message: `docs(spec): ${spec} PR #${record.pr} merged`, landed: record.pr } : edit;
}

function localDate(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

function short(sha: string): string {
  return sha.slice(0, SHORT_SHA);
}
