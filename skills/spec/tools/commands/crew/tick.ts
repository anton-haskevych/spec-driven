import { recordNotices } from "./tick-notices";
import { basename, dirname, join } from "node:path";
import { crewLock } from "../../claims/crew-lock";
import { renderTick, unavailable, type SchedulingResult } from "./tick-result";
import { betweenWrites } from "../../workspaces/admission";
import { executionDeps } from "./runtime";
import { completionProblem } from "../../crew/completion";
import { refill } from "./tick-refill";
import type { QuestionRow } from "../../questions/list";
import { CREW_TICK_USAGE, parseTickArgs } from "../../crew/short-command";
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
import { askCodex } from "../../crew/held-work";
import { participant, readReservations } from "../../crew/machine-participants";
import { receiptId, reservationOf } from "../../crew/reservations-document";
import { deliveryNotices } from "./delivery";
import { closeOutLaunched } from "./tick-close";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { parseRunFile, withLaunched, withState, type LaunchedEntry, type RunFile } from "../../crew/run-state";
import { boardScope, overseenLines, scopeWorld, type CrewScope } from "../../crew/scope";
import type { Task } from "../../plan/docs/phase-doc";
import type { SpecLayout } from "../../pr/groups";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import type { CrewLaunchRequest, CrewLaunchResult } from "./launch-session";
import { systemTickPorts } from "./tick-ports";

export { CREW_TICK_USAGE };


export interface TickWorld {
  delegated?: boolean;
  claimSample?: import("../../board/inputs").ClaimSample;
  prFailure?: string;
  prune?: import("../../crew/pruned-execution").PruneEvidence;
  handoffs?: ReadonlyMap<string, string>;
  joinedActivity?: import("../../board/inputs").BoardInputs["joinedActivity"];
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
  lookup?(branch: string): import("../../pr/gh").PrLookup;
}

export interface Report {
  done: string[];
  forYou: string[];
}

export async function crewTick(projectDir: string, args: readonly string[], deps: CrewDeps = executionDeps(), overrides: Partial<TickPorts> = {}): Promise<string> {
  return renderTick(await scheduleCrew(projectDir, args, deps, overrides));
}

type Plan = SchedulingResult | (() => Promise<SchedulingResult>);

export async function scheduleCrew(projectDir: string, args: readonly string[], deps: CrewDeps, overrides: Partial<TickPorts> = {}): Promise<SchedulingResult> {
  const flags = parseTickArgs(args);
  if (!flags) return unavailable(`usage: ${CREW_TICK_USAGE}`);
  const { spec } = flags;
  const store = runFileStore(projectDir, deps.runner, spec);
  if (!store.ok) return unavailable(`crew tick: ${store.reason}`);
  const ports = { ...systemTickPorts(projectDir, store.value, deps), ...overrides };
  const initial = store.value.read();
  if (initial === undefined) return unavailable(spec ? `crew tick: no run-${spec}.md yet; run crew start --spec ${spec} first` : "crew tick: no run.md yet; run crew start first");
  const problem = deps.pass ? (!deps.pass.authorized(initial) && changed) : controllerProblem(initial, deps, flags.controller);
  if (problem) return unavailable(problem);
  if (flags.prune && (!deps.machine?.automatic || !["paused", "stood-down"].includes(parseRunFile(initial).state ?? "")))
    return unavailable("crew tick: pause the original run before reconciling a verified prune");
  const { path } = store.value;
  const pass = crewLock(join(dirname(dirname(path)), "schedule-" + basename(path)));
  if (!pass) return { kind: "busy", message: "Crew already scheduling this run. Recheck after the current pass." };
  try {
    const plan = await withControl<Plan>(store.value, initial, unavailable(changed), () =>
      ownedTick({ initial, store: store.value, flags, deps, ports, projectDir }));
    const result = typeof plan === "function" ? await betweenWrites(plan) : plan;
    return await recordNotices(store.value, initial, deps, result);
  } finally { pass.release(); }
}

interface TickContext {
  initial: string;
  store: RunFileStore;
  flags: NonNullable<ReturnType<typeof parseTickArgs>>;
  deps: CrewDeps;
  ports: TickPorts;
  projectDir: string;
}

async function ownedTick({ initial, store, flags, deps, ports, projectDir }: TickContext): Promise<Plan> {
  const { spec } = flags;
  const loaded = await ports.world(spec);
  if ((deps.pass && !deps.pass.authorized(initial)) || store.read() !== initial) return unavailable(changed);
  if (!loaded.ok) return unavailable(`crew tick: ${loaded.reason}`);
  if (!loaded.value.sessions.ok) return unavailable(`crew tick: can't read sessions (${loaded.value.sessions.reason}); acting on nothing`);
  const sessions = loaded.value.sessions.value;
  const own = ownSessionId(deps.env);
  const original = recoverRetirement(store, deps, initial);
  if (!original) return unavailable("crew tick: interrupted retirement no longer matches the original assignment");
  const run = parseRunFile(original);
  const scope = tickScope(spec, ports, loaded.value.layouts);
  if (!scope.ok) return unavailable(`crew tick: ${scope.reason}`);
  const agents = ports.agents();
  if (!agents.ok) return unavailable(`crew tick: ${agents.reason}`);
  const world = { ...scopeWorld(loaded.value, scope.value.scope), recoverClaims: deps.machine?.automatic };
  if (flags.prune) world.prune = { ...flags.prune, root: projectDir };
  const report: Report = { done: [...(world.planChange ? [world.planChange] : [])], forYou: overseenLines(scope.value.overseen, sessions, own) };
  return reconcileTick({ initial, store, flags, deps, ports, projectDir }, world, agents.value, scope.value.scope, run, original, report);
}

async function reconcileTick({ store, flags, deps, ports, projectDir }: TickContext, world: TickWorld, agents: Agent[],
  scope: CrewScope, run: RunFile, original: string, report: Report): Promise<Plan> {
  const { spec } = flags;
  const at = isoTimestamp(deps.now());
  const identity = deps.machine?.automatic && runIdentity(store, original, deps.machine.host);
  const records = identity && !flags.noLaunch && run.state === "running" && participant(identity.repository, false);
  const codex = records ? await askCodex(deps, identity.repository, records) : [];
  const pending = pendingLaunches(store, original, deps, run, agents, at, codex);
  if (!pending) return unavailable("crew tick: cannot verify outstanding assignments");
  report.forYou.push(...pending.warnings);
  run.launched = [...run.launched.filter(e => !pending.replaced.includes(e)), ...pending.recovered];
  const blocked = pending.warnings.length > 0 || pending.extra.some(p => p.spec === spec) || pending.unsafe.size > 0 || pending.recovered.length > 0;
  const launched = run.launched.filter(e => (!flags.prune || flags.prune.job === e.id) && !pending.unsafe.has(e.id) && !pending.recovered.includes(e));
  if (deps.pass?.grant.version === 1 && launched.length && !matchingAssignment(deps.pass.grant, launched, pending.verified))
    return unavailable("Keep the assignment for the overseer.");
  const passed = closeOutLaunched({ launched, agents, world: { ...world, delegated: !!deps.pass, verified: pending.verified }, ports, at, report });
  const text = dropFinished(original, world.plans);
  const finished = deps.pass?.grant.version !== 1 && run.state === "running" && !!spec && !blocked && !run.launched.length && !run.unanswered.length
    && finishRun(spec, text, world, projectDir, deps, report);
  const updated = consumePickup(withLaunched(finished ? withState(text, "finished") : text, run.launched), pending.recovered);
  const saved = await saveRetirements({ store, ports, deps, world, agents },
    { original, updated, outcomes: passed, verified: pending.verified });
  if (!saved.ok) return unavailable("crew tick: close-out not finished · " + saved.reason + ". The reservation is kept. The next tick tries again.");
  const { text: next, completed, edits } = saved.value;
  const removed = new Set(completed.map(p => p.outcome.entry.id));
  for (const { lines, outcome } of completed) {
    report.done.push(lines[0] ?? `Closed out ${outcome.entry.title}`);
    report.forYou.push(...lines.slice(1));
  }
  const remaining = run.launched.filter(e => !removed.has(e.id));
  if (completed.some(p => p.outcome.publication?.claim)) {
    const fresh = await ports.world(spec);
    if (!fresh.ok || !fresh.value.sessions.ok || store.read() !== next)
      return unavailable([...report.done, "Claim released. Refresh readiness before launching."].join("\n"));
    world = { ...scopeWorld(fresh.value, scope), recoverClaims: deps.machine?.automatic };
  }
  const waiting = blocked && identity ? readReservations(identity.repository) : [];
  if (waiting && run.state === "running") report.forYou.push(...deliveryNotices({
    world, run, scope, remaining,
    pending: waiting.filter(row => !removed.has(receiptId(row) ?? "")).map(row => reservationOf(row).target),
    lookup: ports.lookup,
  }));
  if (flags.noLaunch && run.state === "running" && !finished)
    report.done.push("Scheduling skipped (--no-launch). Use a normal crew tick to fill free slots while the run is active.");
  const delegatedHold = deps.pass?.grant.version === 1 && (blocked || report.forYou.length > 0 || !!remaining.length);
  return refill({ token: flags.controller, store, pending, codex, remaining, agents, ports, report, world, run, next, projectDir, deps,
    complete: finished || run.state === "finished", closed: removed.size, edits, paused: delegatedHold || flags.noLaunch || run.state !== "running" || finished, scope });
}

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

function matchingAssignment(grant: import("../../crew/run-authority").Grant, launched: LaunchedEntry[],
  verified: ReadonlyMap<string, import("../../crew/reservations-document").ReservedWorker>) {
  const entry = launched[0];
  if (!entry || launched.length !== 1) return false;
  const row = verified.get(entry.id);
  if (!row) return false;
  const reservation = reservationOf(row);
  if (reservation.target.kind !== "execute") return false;
  return grant.stage === "watch"
    ? entry.id === grant.job && reservation.launchKey === grant.key && reservation.target.id === grant.phase
    : grant.stage === "attempt" && reservation.launchKey === grant.attempt;
}
