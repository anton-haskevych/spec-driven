import { betweenWrites } from "../../workspaces/admission";
import { executionDeps } from "./runtime";
import { completionProblem } from "../../crew/completion";
import { refill } from "./tick-refill";
import type { QuestionRow } from "../../questions/list";
import { parseArgs } from "node:util";
import type { ReadyRow } from "../../board/model";
import type { HeldClaim } from "../../claims/rules";
import type { SpecNode } from "../../graph/nodes";
import type { Result } from "../../core/result";
import { isoTimestamp } from "../../core/schedule";
import type { SpecState } from "../../core/spec-state";
import { consumePickup, dropFinished } from "../../crew/retirement";
import { recoverRetirement, saveRetirements } from "./tick-retire";
import type { CloseOut } from "../../crew/close-out";
import { runFileStore, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { controllerProblem, withControl, changed } from "./controller";
import { runIdentity } from "../../crew/background-admission";
import { receiptId } from "../../crew/ordinary-capacity";
import { readReservations } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { deliveryNotices } from "./delivery";
import { closeOutLaunched } from "./tick-close";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { parseRunFile, withLaunched, withState, type LaunchedEntry, type RunFile } from "../../crew/run-state";
import { boardScope, overseenLines, scopeWorld, type CrewScope } from "../../crew/scope";
import { staleToolsLine } from "../../crew/stale-tools";
import type { Task } from "../../plan/docs/phase-doc";
import type { SpecLayout } from "../../pr/groups";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import type { CrewLaunchRequest, CrewLaunchResult } from "./launch-session";
import { systemTickPorts } from "./tick-ports";

export const CREW_TICK_USAGE = "crew tick [--spec <spec>] [--no-launch]";


export interface TickWorld {
  recoverClaims?: boolean;
  prs?: readonly import("../../pr/checks/rollup").PrRow[];
  plans?: import("../../plan/read-plans").PlanSource;
  verified?: ReadonlyMap<string, import("../../crew/reservations-document").ReservedWorker>;
  sessions: Result<LiveSession[]>;
  claims: readonly HeldClaim[];
  ready: readonly ReadyRow[];
  nodes?: ReadonlyMap<string, SpecNode>;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  // A joined phase's tasks: close-out reads a lane's recorded commit from them.
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
  // Open questions of joined specs, from the record; parks of specs in files show as their phases leave ready.
  questions?: readonly QuestionRow[];
  // A spec crew's plan moved since its last tick (joined specs only).
  planChange?: string;
}

export interface TickPorts {
  world(spec?: string): Promise<Result<TickWorld>>;
  // Open spec runs: the whole-board crew leaves their specs alone.
  overseen(): Result<RunFile[]>;
  agents(): Result<Agent[]>;
  closeOut(entry: LaunchedEntry, agents: readonly Agent[], world: TickWorld): CloseOut | undefined;
  // `claude rm` keeps the transcript and the worktree: tick never removes a tree.
  stop(id: string): void;
  launch(request: CrewLaunchRequest): Promise<CrewLaunchResult>;
  // A newer plugin installed beside the one this crew calls.
  lookup?(branch: string): import("../../pr/gh").PrLookup;
  staleTools?(): string | undefined;
}

export interface Report {
  done: string[];
  forYou: string[];
}

export async function crewTick(projectDir: string, args: readonly string[], deps: CrewDeps = executionDeps(), overrides: Partial<TickPorts> = {}): Promise<string> {
  const flags = parseTickArgs(args);
  if (!flags) return `usage: ${CREW_TICK_USAGE}`;
  const { spec } = flags;
  const store = runFileStore(projectDir, deps.runner, spec);
  if (!store.ok) return `crew tick: ${store.reason}`;
  const ports = { ...systemTickPorts(projectDir, store.value, deps), ...overrides };
  const initial = store.value.read();
  if (initial === undefined) return spec ? `crew tick: no run-${spec}.md yet; run crew start --spec ${spec} first` : "crew tick: no run.md yet; run crew start first";
  const problem = controllerProblem(initial, deps, flags.controller);
  if (problem) return problem;
  const plan = await withControl<string | (() => Promise<string>)>(store.value, initial, changed, () =>
    ownedTick({ initial, store: store.value, flags, deps, ports, projectDir }));
  return typeof plan === "string" ? plan : betweenWrites(plan);
}

interface TickContext {
  initial: string;
  store: RunFileStore;
  flags: NonNullable<ReturnType<typeof parseTickArgs>>;
  deps: CrewDeps;
  ports: TickPorts;
  projectDir: string;
}

async function ownedTick({ initial, store, flags, deps, ports, projectDir }: TickContext) {
  const { spec } = flags;
  const loaded = await ports.world(spec);
  if (store.read() !== initial) return changed;
  if (!loaded.ok) return `crew tick: ${loaded.reason}`;
  if (!loaded.value.sessions.ok) return `crew tick: can't read sessions (${loaded.value.sessions.reason}); acting on nothing`;
  const sessions = loaded.value.sessions.value;
  const own = ownSessionId(deps.env);
  const original = recoverRetirement(store, deps, initial);
  if (!original) return "crew tick: interrupted retirement no longer matches the original assignment";
  const run = parseRunFile(original);
  const scope = tickScope(spec, ports, loaded.value.layouts);
  if (!scope.ok) return `crew tick: ${scope.reason}`;
  const agents = ports.agents();
  if (!agents.ok) return `crew tick: ${agents.reason}`;
  let world = { ...scopeWorld(loaded.value, scope.value.scope), recoverClaims: deps.machine?.automatic };
  const stale = (ports.staleTools ?? (() => staleToolsLine(import.meta.dir)))();
  const report: Report = { done: [...(stale ? [stale] : []), ...(world.planChange ? [world.planChange] : [])], forYou: overseenLines(scope.value.overseen, sessions, own) };
  let text = original;
  const at = isoTimestamp(deps.now());
  const pending = pendingLaunches(store, original, deps, run, agents.value, at);
  if (!pending) return "crew tick: cannot verify outstanding assignments";
  report.forYou.push(...pending.warnings);
  run.launched.push(...pending.recovered);
  const blocked = pending.warnings.length > 0 || pending.extra.some(p => p.spec === spec) || pending.unsafe.size > 0 || pending.recovered.length > 0;
  const launched = run.launched.filter(e => !pending.unsafe.has(e.id) && !pending.recovered.includes(e));
  const passed = closeOutLaunched({ launched, agents: agents.value, world: { ...world, verified: pending.verified }, ports, at, report });
  const remaining = run.launched.filter(e => !passed.removed.has(e.id));
  text = dropFinished(text, world.plans);
  const identity = deps.machine?.automatic && runIdentity(store, original, deps.machine.host);
  const waiting = blocked && identity ? readReservations(identity.repository) : [];
  if (waiting && run.state === "running") report.forYou.push(...deliveryNotices({
    world, run, scope: scope.value.scope, remaining,
    pending: waiting.filter(row => !passed.removed.has(receiptId(row) ?? "")).map(row => reservationOf(row).target),
    lookup: ports.lookup,
  }));
  const finished = run.state === "running" && !!spec && !blocked && !run.launched.length && !run.unanswered.length
    && finishRun(spec, text, world, projectDir, deps, report);
  const updated = consumePickup(withLaunched(finished ? withState(text, "finished") : text, run.launched), pending.recovered);
  const observation = !finished && run.runner ? { plans: world.plans, recovered: pending.recovered, warnings: report.forYou } : undefined;
  const next = await saveRetirements({ store, ports, deps, world, agents: agents.value },
    { original, updated, outcomes: passed.outcomes, verified: pending.verified, observation });
  if (!next) return "crew tick: close-out changed. Preserve the reservation and reconcile.";
  if (passed.outcomes.some(o => o.publication?.claim)) {
    const fresh = await ports.world(spec);
    if (!fresh.ok || !fresh.value.sessions.ok || store.read() !== next)
      return [...report.done, "Claim released. Refresh readiness before launching."].join("\n");
    world = { ...scopeWorld(fresh.value, scope.value.scope), recoverClaims: deps.machine?.automatic };
  }
  return refill({ pending, remaining, agents: agents.value, ports, report, world, run, next, projectDir, deps,
    closed: passed.removed.size, paused: flags.noLaunch || run.state !== "running" || finished, scope: scope.value.scope });
}

function parseTickArgs(args: readonly string[]): { spec?: string; controller?: string; noLaunch: boolean } | undefined {
  try {
    const { values } = parseArgs({ args: [...args], options: { controller: { type: "string" }, spec: { type: "string" }, "no-launch": { type: "boolean" } }, strict: true });
    return { controller: values.controller, ...(values.spec ? { spec: values.spec } : {}), noLaunch: values["no-launch"] === true };
  } catch {
    return undefined;
  }
}

// A spec crew sees its spec; the whole-board crew everything but the specs with an open run of their own.
function tickScope(spec: string | undefined, ports: TickPorts, layouts: ReadonlyMap<string, SpecLayout>): Result<{ scope: CrewScope; overseen: readonly RunFile[] }> {
  if (spec !== undefined) return { ok: true, value: { scope: { spec }, overseen: [] } };
  const overseen = ports.overseen();
  if (!overseen.ok) return overseen;
  return { ok: true, value: { scope: boardScope(overseen.value, layouts), overseen: overseen.value } };
}

function finishRun(spec: string, text: string, world: TickWorld, projectDir: string, deps: CrewDeps, report: Report) {
  const problem = completionProblem(spec, text, world, projectDir, deps);
  if (problem && problem !== "unfinished phase") report.forYou.push(spec + " held · " + problem);
  if (!problem) report.done.push(`Finished: ${spec} has no open phase and no session out; run ended`);
  return !problem;
}
