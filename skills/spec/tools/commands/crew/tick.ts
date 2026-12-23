import { realpathSync } from "node:fs";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { recordNotices } from "./tick-notices";
import { basename, dirname, join } from "node:path";
import { crewLock } from "../../claims/crew-lock";
import { renderTick, unavailable, type SchedulingResult } from "./tick-result";
import { awaitAdmission, betweenWrites, contention, yieldWriter } from "../../workspaces/admission";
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
import { consumePickup, continuations, dropFinished, unfinishedIn } from "../../crew/retirement";
import type { UnlandedPhase } from "../../crew/landed-work";
import type { RunLaunch } from "../../crew/settle-launch";
import { settleOtherRuns } from "./settle-other-runs";
import { ownControl, recoverRetirement, settleLaunches } from "./tick-settle";
import { runFileStore, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { controllerHolder, controllerProblem, withControl, changed } from "../../crew/controller";
import { settleClaims } from "../../crew/settle-claims";
import { askCodex, readUnlanded } from "../../crew/held-work";
import { participant } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { deliveryNotices } from "./delivery";
import { releasingIn } from "./releasing-crew";
import { releaseIn, releaseTurn } from "./tick-release";
import { parseLaunchTitle } from "../../launch/title";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { settleMessages } from "../../crew/settle-messages";
import { adoptLostReplies } from "../../crew/lost-reply";
import { parseRunFile, withLaunched, withState, type RunFile } from "../../crew/run-state";
import { boardScope, inScope, overseenLines, scopeWorld, type CrewScope } from "../../crew/scope";
import type { Task } from "../../plan/docs/phase-doc";
import type { SpecLayout } from "../../pr/groups";
import type { KnownWorker } from "../../runtime/worker-host";
import type { LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import type { CrewLaunchRequest } from "./launch-request";
import type { CrewLaunchResult } from "./launch-session";
import { systemTickPorts } from "./tick-ports";

export { CREW_TICK_USAGE };


export interface TickWorld {
  delegated?: boolean;
  claimSample?: import("../../board/inputs").ClaimSample;
  prFailure?: string;
  // Merges a waiting phase needs that this read could prove but did not write: a background pass writes nothing.
  owedMerges?: import("../../board/inputs").BoardInputs["owedMerges"];
  handoffs?: ReadonlyMap<string, string>;
  joinedActivity?: import("../../board/inputs").BoardInputs["joinedActivity"];
  prs?: readonly import("../../pr/checks/rollup").PrRow[];
  plans?: import("../../plan/read-plans").PlanSource;
  sessions: Result<LiveSession[]>;
  claims: readonly HeldClaim[];
  ready: readonly ReadyRow[];
  nodes?: ReadonlyMap<string, SpecNode>;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  // A joined phase's tasks: they name the commits its work landed in.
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
  lastWords?(worker: KnownWorker): Promise<string | undefined>;
  // `claude rm` keeps the transcript and the worktree: tick never removes a tree.
  stop(worker: KnownWorker): Promise<Result<true>>;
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
  const first = store.value.read();
  if (first === undefined) return unavailable(spec ? `crew tick: no run-${spec}.md yet; run crew start --spec ${spec} first` : "crew tick: no run.md yet; run crew start first");
  const problemIn = (text: string) => deps.pass ? (!deps.pass.authorized(text) && changed) : controllerProblem(text, deps, flags.controller);
  const problem = problemIn(first);
  if (problem) return unavailable(problem);
  const { path } = store.value;
  const pass = crewLock(join(dirname(dirname(path)), "schedule-" + basename(path)));
  if (!pass) return { kind: "busy", message: "Crew already scheduling this run. Recheck after the current pass." };
  try {
    // A launch holds the controller for a moment at each step and may write its receipt meanwhile.
    const plan = await awaitAdmission<Plan>("crew tick", async () => {
      const initial = store.value.read();
      const moved = initial === undefined ? changed : problemIn(initial);
      if (initial === undefined || moved) return { ok: true, value: unavailable(moved || changed) };
      const busy = contention(controllerHolder(store.value) + " still works on this run. The next tick tries again.");
      return withControl<Result<Plan>>(store.value, initial, busy, async () =>
        ({ ok: true, value: await ownedTick({ initial, store: store.value, flags, deps, ports, projectDir }) }));
    }, yieldWriter);
    if (!plan.ok) return unavailable(plan.reason);
    const result = typeof plan.value === "function" ? await betweenWrites(plan.value) : plan.value;
    return await recordNotices(store.value, first, deps, result);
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
  const original = recoverRetirement(store, repositoryOf(store), deps, initial);
  if (!original) return unavailable("crew tick: a close that was interrupted could not be finished. The next tick tries again.");
  const run = parseRunFile(original);
  const scope = tickScope(spec, ports, loaded.value.layouts);
  if (!scope.ok) return unavailable(`crew tick: ${scope.reason}`);
  const world = scopeWorld(loaded.value, scope.value.scope);
  const report: Report = { done: [...(world.planChange ? [world.planChange] : [])], forYou: overseenLines(scope.value.overseen, sessions, own) };
  return reconcileTick({ initial, store, flags, deps, ports, projectDir }, world, scope.value.scope, run, original, report);
}

async function reconcileTick({ store, flags, deps, ports, projectDir }: TickContext, world: TickWorld,
  scope: CrewScope, run: RunFile, original: string, report: Report): Promise<Plan> {
  const { spec } = flags;
  const at = isoTimestamp(deps.now());
  const repository = repositoryOf(store);
  const automatic = !!deps.machine?.automatic;
  // Also when nothing is launched or the crew is paused: an ended Codex worker is closed on every tick.
  const records = automatic && participant(repository, false);
  if (records) await settleMessages(deps, store, original);
  const codex = records ? await askCodex(deps, repository, records) : [];
  if (automatic) await adoptLostReplies(store, deps, original, repository);
  const pending = pendingLaunches(store, original, deps, run, at, codex);
  if (!pending) return unavailable("crew tick: cannot verify outstanding assignments");
  report.forYou.push(...pending.warnings);
  const launches = pending.judged.filter(({ entry }) => !pending.replaced.includes(entry));
  if (deps.pass?.grant.version === 1 && launches.length && !matchingAssignment(deps.pass.grant, launches))
    return unavailable("Keep the assignment for the overseer.");
  run.launched = [...run.launched.filter(e => !pending.replaced.includes(e)), ...pending.recovered];
  const updated = consumePickup(withLaunched(original, run.launched), pending.recovered);
  if (original === updated ? store.read() !== original : !changeIfUnchanged(store.path, original, updated)) return unavailable(changed);
  const pass = { store, repository, deps, world, root: projectDir, ports, codex, at };
  const { settled, releasedClaim, edits, stopped } = await settleLaunches({ ...pass, control: ownControl(deps) }, launches, report);
  if (stopped) return unavailable([...report.done, "crew tick: close-out not finished · " + stopped + ". The next tick tries again."].join("\n"));
  const others = automatic && deps.pass?.grant.version !== 1 && world.sessions.ok
    ? await settleOtherRuns({ ...pass, sessions: world.sessions.value, own: ownSessionId(deps.env) }, report) : undefined;
  const claims = automatic && deps.pass?.grant.version !== 1 ? await settleClaims(projectDir, repository, deps, codex) : undefined;
  report.done.push(...claims?.done ?? []);
  report.forYou.push(...claims?.waiting ?? []);
  const release = await releaseTurn({ root: projectDir, spec, crew: () => releasingIn(store), deps, world, running: run.state === "running", background: !!deps.pass });
  report.done.push(...release.done);
  report.forYou.push(...release.forYou);
  if (releasedClaim || others?.releasedClaim || claims?.released || release.wrote) {
    const before = store.read();
    const fresh = await ports.world(spec);
    if (!fresh.ok || !fresh.value.sessions.ok || store.read() !== before)
      return unavailable([...report.done, "The board changed. Refresh readiness before launching."].join("\n"));
    world = scopeWorld(fresh.value, scope);
  }
  const text = store.read();
  if (!text) return unavailable(changed);
  const remaining = parseRunFile(text).launched;
  const left = automatic ? participant(repository, false) : { workers: [], launches: [] };
  if (!left) return unavailable("crew tick: cannot verify outstanding assignments");
  const inPlay = [...world.ready, ...continuations(text), ...spec ? [{ spec }] : []].map(row => row.spec).filter(name => inScope(name, scope));
  const unlanded = readUnlanded(deps, { projectDir, repository, records: left, world, specs: inPlay });
  const blocked = pending.warnings.length > 0 || pending.recovered.length > 0 || pending.extra.some(p => p.spec === spec);
  const offered = dropFinished(text, world.plans, unlanded);
  const finished = !releaseIn(world, spec) && deps.pass?.grant.version !== 1 && run.state === "running" && !!spec && !blocked && !launches.length && !remaining.length
    && !run.unanswered.length && finishRun(spec, offered, { ...world, unlanded }, projectDir, deps, report);
  const next = finished ? withState(offered, "finished") : offered;
  if (next === text ? store.read() !== text : !changeIfUnchanged(store.path, text, next)) return unavailable(changed);
  if (run.state === "running") report.forYou.push(...deliveryNotices({
    world, run, scope, unlanded, lookup: ports.lookup,
    assigned: [...left.workers.map(row => reservationOf(row).target).map(({ id, ...work }) => ({ ...work, target: id })), ...remaining.flatMap(({ title }) => {
      const { sub, spec: on, phase, group } = parseLaunchTitle(title) ?? {};
      return on && (sub === "execute" || sub === "babysit") ? [{ kind: sub, spec: on, target: phase ?? group ?? "" }] : [];
    })],
  }));
  if (flags.noLaunch && run.state === "running" && !finished)
    report.done.push("Scheduling skipped (--no-launch). Use a normal crew tick to fill free slots while the run is active.");
  const delegatedHold = deps.pass?.grant.version === 1 && (blocked || report.forYou.length > 0 || !!remaining.length);
  return refill({ token: flags.controller, inspected: flags.inspected, store, pending, codex, remaining, unlanded, ports, report, world, run, next, projectDir, deps,
    complete: finished || run.state === "finished", closed: settled.length + (others?.settled.length ?? 0), edits, paused: delegatedHold || flags.noLaunch || run.state !== "running" || finished, scope });
}

function tickScope(spec: string | undefined, ports: TickPorts, layouts: ReadonlyMap<string, SpecLayout>): Result<{ scope: CrewScope; overseen: readonly RunFile[] }> {
  if (spec !== undefined) return { ok: true, value: { scope: { spec }, overseen: [] } };
  const overseen = ports.overseen();
  if (!overseen.ok) return overseen;
  return { ok: true, value: { scope: boardScope(overseen.value, layouts), overseen: overseen.value } };
}

function finishRun(spec: string, text: string, world: TickWorld & { unlanded: readonly UnlandedPhase[] }, projectDir: string, deps: CrewDeps, report: Report) {
  const problem = completionProblem(spec, world, projectDir, deps) ?? (unfinishedIn(text) ? "outstanding assignment" : undefined);
  if (problem && problem !== "unfinished phase") report.forYou.push(spec + " held · " + problem);
  if (!problem) report.done.push(`Finished: ${spec} has no open phase and no session out; run ended`);
  return !problem;
}

function matchingAssignment(grant: import("../../crew/run-authority").Grant, launches: readonly RunLaunch[]) {
  const [launch] = launches;
  if (!launch?.worker || launches.length !== 1) return false;
  const reservation = reservationOf(launch.worker);
  if (reservation.target.kind !== "execute") return false;
  return grant.stage === "watch"
    ? launch.entry.id === grant.job && reservation.launchKey === grant.key && reservation.target.id === grant.phase
    : grant.stage === "attempt" && reservation.launchKey === grant.attempt;
}

const repositoryOf = (store: RunFileStore) => realpathSync.native(dirname(dirname(dirname(store.path))));
