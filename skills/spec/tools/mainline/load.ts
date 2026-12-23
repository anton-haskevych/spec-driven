import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadBacklog, type BacklogItem } from "../backlog/items";
import type { BaseRef, SpecStage } from "../board/inputs";
import { bringCommit } from "../core/bring-commit";
import { gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import { listSpecs, type SpecFolder } from "../core/spec-folders";
import type { SpecState } from "../core/spec-state";
import { nodesFromSpecs, type SpecNode } from "../graph/nodes";
import { readPlans, type PlanSource } from "../plan/read-plans";
import { loadSettings, type ProjectSettings } from "../playbook/settings";
import { originTip, pinDefault } from "../publish/snapshot";
import { gitRecordReadPort, type ReadFrom } from "../record/read";
import { isLive } from "../record/shared-record";
import type { Shared } from "../sync/shared";
import { baseCache, PUBLISHED_OBJECTS } from "./base-cache";

export interface MainlineOptions {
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
  states: Map<string, SpecState>;
  stages: Map<string, SpecStage>;
  backlog: BacklogItem[];
  settings: ProjectSettings;
  duplicates: string[];
  plans: PlanSource;
}

export interface BaseProject {
  commonDir: string;
  root: string;
  dir: string;
}

export async function loadMainline(git: Git, branch: string, options: MainlineOptions): Promise<Result<Mainline>> {
  const pinned = pinBase(git, branch, options);
  if (!pinned.ok) return pinned;
  const { sha, fetch } = pinned.value;
  const date = git.out(["log", "-1", "--format=%cI", sha], PUBLISHED_OBJECTS);
  if (!date.ok) return date;
  const project = await baseProject(git, sha);
  if (!project.ok) return project;
  const { commonDir, dir } = project.value;
  const settings = loadSettings(dir, "origin");
  const { shared, now } = options;
  const own = shared && gitRecordReadPort(git);
  const plans = readPlans(git, { from: settings.board.record ? options.from : "clone", now, ...(own && { read: { ...own, shared: () => shared.record } }) });
  const readAt = options.from === "hub" && shared ? { readAt: new Date(shared.readAt).toISOString() } : {};
  return { ok: true, value: { base: { branch, sha, date: date.value, fetch, ...readAt }, commonDir, settings, plans, ...loadSpecDocs(dir, plans) } };
}

// The spec docs at `sha`, extracted to the shared cache: `root` is the repo root there, `dir` this project.
export async function baseProject(git: Git, sha: string): Promise<Result<BaseProject>> {
  const commonDir = gitCommonDir(git);
  if (!commonDir.ok) return commonDir;
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!prefix.ok) return prefix;
  const cache = await baseCache(git, sha, commonDir.value);
  if (!cache.ok) return cache;
  return { ok: true, value: { commonDir: commonDir.value, root: cache.value, dir: join(cache.value, prefix.value) } };
}

function pinBase(git: Git, branch: string, options: MainlineOptions): Result<{ sha: string; fetch: BaseRef["fetch"] }> {
  if (options.from === "hub") return sharedBase(git, branch, options);
  const pinned = options.from === "clone" ? undefined : pinDefault(git, branch, { timeoutMs: options.timeoutMs });
  if (pinned?.ok) return { ok: true, value: { sha: pinned.value, fetch: { ok: true, value: undefined } } };
  const local = originTip(git, branch);
  if (!local.ok || !local.value) return { ok: false, reason: `no origin/${branch} ref` };
  return { ok: true, value: { sha: local.value, fetch: pinned ?? "local" } };
}

// Main as the last round found it. This clone can be ahead of that, right after it published something itself.
function sharedBase(git: Git, branch: string, { shared, now }: MainlineOptions): Result<{ sha: string; fetch: BaseRef["fetch"] }> {
  const own = originTip(git, branch);
  const tip = shared?.main?.name === branch ? shared.main.tip : undefined;
  const ahead = tip !== undefined && own.ok && own.value !== tip && git.run(["merge-base", "--is-ancestor", tip, own.value]).code === 0;
  if (tip !== undefined && !ahead && bringCommit(git, tip)) return { ok: true, value: { sha: tip, fetch: freshness(shared, now) } };
  if (!own.ok || !own.value) return { ok: false, reason: `no origin/${branch} ref` };
  return { ok: true, value: { sha: own.value, fetch: ahead ? freshness(shared, now) : { ok: false, reason: shared?.problem ?? "no session here has read the remote yet" } } };
}

function freshness(shared: Shared | undefined, now: Date): Result<void> {
  if (shared && isLive(shared.readAt, now.getTime())) return { ok: true, value: undefined };
  return { ok: false, reason: shared?.problem ?? "the remote wasn't read lately" };
}

function loadSpecDocs(projectDir: string, plans: PlanSource): Omit<Mainline, "base" | "commonDir" | "settings" | "plans"> {
  const specs = listSpecs(projectDir);
  const states = new Map<string, SpecState>();
  for (const spec of specs) if (!states.has(spec.name)) states.set(spec.name, plans.state(spec));
  const stages = new Map<string, SpecStage>();
  for (const [name, state] of states) if (!state.hasProgress) stages.set(name, stageOf(state.spec));
  return {
    nodes: nodesFromSpecs(specs, plans),
    states,
    stages,
    backlog: loadBacklog(projectDir),
    duplicates: duplicateNames(specs),
  };
}

function stageOf(spec: SpecFolder): SpecStage {
  const hasBrief = existsSync(join(spec.dir, "product-brief.md"));
  return hasBrief && !existsSync(join(spec.dir, "seed.md")) ? "create" : "prep";
}

function duplicateNames(specs: readonly SpecFolder[]): string[] {
  const names = specs.map((spec) => spec.name);
  return [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
}
