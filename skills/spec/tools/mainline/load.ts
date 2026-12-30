import { committedBacklog, type BacklogItem } from "../backlog/items";
import type { BaseRef, SpecStage } from "../board/inputs";
import { bringCommit } from "../core/bring-commit";
import { gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { CommittedDocs, SpecDocs } from "../core/spec-docs";
import type { SpecState } from "../core/spec-state";
import { nodesFromSpecs, type SpecNode } from "../graph/nodes";
import { readPlans, type PlanSource } from "../plan/read-plans";
import { parseSettings, publishedSettings, type ProjectSettings } from "../playbook/settings";
import { originTip, pinDefault } from "../publish/snapshot";
import { gitRecordReadPort, type ReadFrom } from "../record/read";
import { isLive } from "../record/shared-record";
import { sharedMain, type Shared } from "../sync/shared";
import { PUBLISHED_OBJECTS } from "./committed-files";
import { documentsAt, type ReadingPlans } from "./main-documents";

export interface MainlineOptions {
  names?: readonly string[];
  timeoutMs: number;
  now: Date;
  from: ReadFrom;
  // With `hub`: what it said. Without it a clone has what it fetched itself.
  shared?: Shared;
}

export interface Mainline {
  base: BaseRef;
  commonDir: string;
  nodes: Map<string, SpecNode>;
  states: Map<string, SpecState<SpecDocs>>;
  stages: Map<string, SpecStage>;
  backlog: BacklogItem[];
  settings: ProjectSettings;
  duplicates: string[];
  plans: PlanSource;
}

export function loadMainline(git: Git, branch: string, options: MainlineOptions): Result<Mainline> {
  const pinned = pinBase(git, branch, options);
  if (!pinned.ok) return pinned;
  const { sha, fetch } = pinned.value;
  const date = git.out(["log", "-1", "--format=%cI", sha], PUBLISHED_OBJECTS);
  if (!date.ok) return date;
  const commonDir = gitCommonDir(git);
  if (!commonDir.ok) return commonDir;
  const { shared, now } = options;
  let observed: { plans: PlanSource; settings: ProjectSettings } | undefined;
  function source(settings: ProjectSettings) {
    if (observed) return observed;
    const own = gitRecordReadPort(git);
    const port = own && shared ? { ...own, shared: () => shared.record } : own;
    const plans = readPlans(port, { from: settings.board.record ? options.from : "clone", now });
    return observed = { plans, settings };
  }
  const scope = options.names && { names: new Set(options.names), joined: (text?: string) => source(parseSettings(text, true).settings).plans.isJoined };
  const docs = documentsAt(git, sha, scope);
  if (!docs.ok) return docs;
  const { settings, plans } = observed ?? source(publishedSettings(docs.value).settings);
  const readAt = options.from === "hub" && shared ? { readAt: new Date(shared.readAt).toISOString() } : {};
  return { ok: true, value: { base: { branch, sha, date: date.value, fetch, ...readAt }, commonDir: commonDir.value, settings, plans, ...loadSpecDocs(docs.value, plans, scope) } };
}

// Main's spec documents, for a command that needs nothing else of main. Undefined: this clone has no main to read.
export function mainDocuments(git: Git, branch: string, scope?: ReadingPlans): CommittedDocs | undefined {
  const { sha } = newestMain(git, branch, sharedMain(git));
  const docs = sha === undefined ? undefined : documentsAt(git, sha, scope);
  return docs?.ok ? docs.value : undefined;
}

function pinBase(git: Git, branch: string, options: MainlineOptions): Result<{ sha: string; fetch: BaseRef["fetch"] }> {
  if (options.from === "hub") return sharedBase(git, branch, options);
  const pinned = options.from === "clone" ? undefined : pinDefault(git, branch, { timeoutMs: options.timeoutMs });
  if (pinned?.ok) return { ok: true, value: { sha: pinned.value, fetch: { ok: true, value: undefined } } };
  const local = originTip(git, branch);
  if (!local.ok || !local.value) return { ok: false, reason: `no origin/${branch} ref` };
  return { ok: true, value: { sha: local.value, fetch: pinned ?? "local" } };
}

function sharedBase(git: Git, branch: string, { shared, now }: MainlineOptions): Result<{ sha: string; fetch: BaseRef["fetch"] }> {
  const { sha, fromRound } = newestMain(git, branch, shared?.main);
  if (sha === undefined) return { ok: false, reason: `no origin/${branch} ref` };
  return { ok: true, value: { sha, fetch: fromRound ? freshness(shared, now) : { ok: false, reason: shared?.problem ?? "no session here has read the remote yet" } } };
}

// Main as the last round found it. This clone can be ahead of that, right after it published something itself.
function newestMain(git: Git, branch: string, main: Shared["main"]): { sha?: string; fromRound: boolean } {
  const own = originTip(git, branch);
  const tip = main?.name === branch ? main.tip : undefined;
  const ahead = tip !== undefined && own.ok && own.value !== tip && git.run(["merge-base", "--is-ancestor", tip, own.value]).code === 0;
  if (tip !== undefined && !ahead && bringCommit(git, tip)) return { sha: tip, fromRound: true };
  return { ...(own.ok && own.value && { sha: own.value }), fromRound: ahead };
}

function freshness(shared: Shared | undefined, now: Date): Result<void> {
  if (shared && isLive(shared.readAt, now.getTime())) return { ok: true, value: undefined };
  return { ok: false, reason: shared?.problem ?? "the remote wasn't read lately" };
}

function loadSpecDocs(docs: CommittedDocs, plans: PlanSource, scope?: ReadingPlans): Omit<Mainline, "base" | "commonDir" | "settings" | "plans"> {
  const specs = docs.specs();
  const states = new Map<string, SpecState<SpecDocs>>();
  for (const spec of specs) if (!states.has(spec.name)) states.set(spec.name, plans.state(spec));
  const stages = new Map<string, SpecStage>();
  for (const [name, state] of states) if (!state.hasProgress) stages.set(name, stageOf(state.spec));
  return {
    nodes: nodesFromSpecs(specs, plans),
    states,
    stages,
    backlog: scope ? [] : committedBacklog(docs),
    duplicates: duplicateNames(specs),
  };
}

function stageOf(spec: SpecDocs): SpecStage {
  return spec.has("product-brief.md") && !spec.has("seed.md") ? "create" : "prep";
}

function duplicateNames(specs: readonly SpecDocs[]): string[] {
  const names = specs.map((spec) => spec.name);
  return [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
}
