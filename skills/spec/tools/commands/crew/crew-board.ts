import { startFacts, type StartFacts } from "../../crew/start-evidence";
import { gitAt } from "../../core/git";
import { localHeads } from "../../plan/merge-proof";
import { readySet } from "../../ready/ready-set";
import { startsByItself } from "../../ready/who-runs";
import { pendingDocumentWork } from "../../hub/document-tables";
import { rowKey } from "../../core/row-key";
import type { Result } from "../../core/result";
import { factsOf, scopeOf, termsOf, type CrewFacts } from "../../crew/crew-facts";
import { atWorkNow, type AtWork } from "../../crew/at-work";
import type { Choice } from "../../crew/actions/tick";
import { closedWork } from "../../crew/closed-work";
import { completionProblem, finishedLine } from "../../crew/completion";
import type { CrewDeps } from "../../crew/deps";
import type { LaunchWorld } from "../../crew/launch-ports";
import type { Pick as Work } from "../../crew/pick";
import { inspectionLine, recordInspection, uninspected } from "../../crew/plan-inspection";
import { workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { startOrder, type Placing, type Room } from "../../crew/rules/cloud-places";
import { moveProblem } from "../../crew/rules/cloud-destination";
import { changedRefill, refillDestination } from "../../crew/rules/refill";
import { fullCloud, fullCrew, occupies, phasesOnSlots, type Crews, type Worker } from "../../crew/rules/crews";
import { changeRun } from "../../crew/rules/starting";
import { finish } from "../../crew/rules/takeover";
import { remember } from "../../crew/run-notes";
import { inScope, scopeWorld, type CrewScope } from "../../crew/scope";
import type { Seen } from "../../crew/worker-observer";
import { launchTitle } from "../../launch/title";
import type { QuestionRow } from "../../questions/list";
import { appOf } from "../../runtime/identity";
import { guardedWrite } from "../../runtime/write-guard";
import { inspectionOf } from "./asking-crew";
import { roomInCloud, stayLine } from "./cloud-filling";
import { blockedThere, missingSetup } from "./cloud-objection";
import { unavailable } from "./cloud-profile";
import { initialPicks, type MovePick } from "./cloud-moves";
import { renewLimit } from "./known-limit";
import { checkPreviousDelivery, deliveryNotices } from "./delivery";
import { releasingCrew } from "./releasing-crew";
import { wordsOfStopped } from "./last-words";
import { sendBeforeStart } from "./send-before-start";
import { secondLook } from "./second-look";
import { startCheck } from "./start-check";
import type { ObserveBoard, Report, TickBoards, TickWorld } from "./tick-world";
import { releaseIn, releaseTurn } from "./tick-release";
import type { selectWork } from "./tick-selection";

// What the board says to one crew in one tick: what it may start, what waits, and whether it is finished.

export interface CrewPass {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  boards: TickBoards & { observe: ObserveBoard };
  run: string;
  by: string;
  // Not the overseer's own tick. It starts work and tells nobody anything.
  background: boolean;
  noLaunch: boolean;
  // The code that says which changed plans the overseer read.
  inspected?: string;
}

type Picked = Work & { facts?: StartFacts; move?: MovePick["move"]; filled?: boolean };

const TRY_AGAIN_MS = 5 * 60_000;

interface Asked {
  seen: ReadonlyMap<string, Seen>;
  wordsOf(worker: Worker): Promise<string | undefined>;
}

export interface Decided {
  // The crew as it was before the board was read, and when that was.
  facts: CrewFacts;
  at: number;
  world: TickWorld;
  scope: CrewScope;
  others: AtWork;
  finished: boolean;
  questions: readonly QuestionRow[];
  // It sent nobody to the cloud by itself, whatever its number says.
  cloudHeld: boolean;
  // Why work waits. It can still grow while other work is tried in place of what could not start.
  waits(): string[];
  // What could only start here, and found no place. It waits for no person, except in a crew without workers here.
  stays(): string | undefined;
}

export function crewBoard(pass: CrewPass, report: Report) {
  const { root, crews, deps, boards, by, background } = pass;
  const { runner } = deps;
  const picks = new Map<string, Picked>();
  let releaseTried = false;
  let decided: Decided | undefined;
  let problem: string | undefined;

  async function read(facts: CrewFacts, refresh?: true): Promise<TickWorld | undefined> {
    const loaded = await boards.world(facts.run.spec, refresh);
    problem = !loaded.ok ? loaded.reason : loaded.value.sessions.ok ? undefined : `can't read sessions (${loaded.value.sessions.reason}); acting on nothing`;
    return loaded.ok && !problem ? loaded.value : undefined;
  }

  async function afterRelease(world: TickWorld, facts: CrewFacts): Promise<TickWorld | undefined> {
    const { run } = facts;
    if (releaseTried || !releaseIn(world, run.spec)) return world;
    releaseTried = true;
    const step = await guardedWrite(() => releaseTurn({ root, spec: run.spec, crew: () => releasingCrew(factsOf(crews, run.id), crews, by), deps, world, running: run.state === "running", background }));
    if (!step.ok) { problem = step.reason; return; }
    report.done.push(...step.value.done);
    report.forYou.push(...step.value.forYou);
    return step.value.needsRefresh ? read(facts, true) : world;
  }

  async function choose(rows: Crews, { seen, wordsOf }: Asked): Promise<Iterable<Choice>> {
    const before = factsOf(crews, pass.run, rows);
    const at = deps.now().getTime();
    const unsent = startsWork(before) && canStart() ? await sendBeforeStart({ root, deps, spec: before.run.spec }) : undefined;
    const loaded = await read(before);
    const fresh = loaded && await afterRelease(loaded, before);
    if (!fresh) return [];
    if (releaseIn(loaded, before.run.spec)) rows = crews.store.read();
    const facts = rows === before.crews ? before : factsOf(crews, pass.run, rows);
    const { run } = facts;
    if (run.overseer !== by || run.state === "finished") { problem = "this crew changed during the release"; return []; }
    const scope = scopeOf(facts, fresh.layouts);
    const terms = termsOf(facts);
    const world = checkPreviousDelivery(scopeWorld(fresh, scope), terms, root, runner);
    const workers = rows.workers.filter(({ project }) => project === run.project);
    const inPlay = [...world.ready, ...closedWork({ ok: true, value: workers }, []).again, ...run.spec === undefined ? [] : [{ spec: run.spec }]].map(({ spec }) => spec).filter((spec) => inScope(spec, scope));
    const others = atWorkNow({ workers, seen, world, specs: inPlay, root, runner });
    const finished = run.state === "running" && !world.gap && finishIfDone(facts, world, others);
    if (run.state === "running") report.forYou.push(...deliveryNotices({ world, evidence: localHeads(gitAt(root, runner)), run: terms, scope, unlanded: others.unlanded, lookup: boards.lookup, assigned: workers.filter(occupies) }));
    const { unread, toRead } = inspect(facts, world, others);
    const words = await wordsOfStopped(world, others.closed, wordsOf);
    const paused = !startsWork(facts) || finished;
    const asked = { world, run: terms, unread, unsent, projectDir: root, deps, scope, paused, holds: others.holds.filter(({ target }) => target.kind === "execute"), awaited: others.awaited, closed: others.closed, lastWords: (worker: Worker) => words.get(worker) };
    const here = Math.max(0, run.workers - phasesOnSlots(rows, run));
    const { moves, places, cloud, result } = await initialPicks({ ...asked, slots: here }, run, workers, crews.hub,
      ({ host, home }) => renewLimit(crews.hub, deps, host, home));
    decided = { cloudHeld: cloud.held !== undefined, facts, at, world, scope, others, finished, questions: result.questions, waits: () => [...moves.waits, ...result.notices, ...toRead ? [toRead] : [], ...result.reasons, ...!paused && cloud.held ? [cloud.held] : []],
      stays: () => places && stayLine(places.waiting(), run) };
    return choicesOf(result, places, moves.picks, background ? failedLately(workers) : () => false);
  }

  function* choicesOf(result: ReturnType<typeof selectWork>, places: Placing | undefined, moves: readonly MovePick[], isSkipped: (pick: Picked) => boolean): Generator<Choice> {
    for (const pick of moves) if (!isSkipped(pick)) yield choiceOf(pick);
    for (const pick of places ? filling(result, places) : result.picks) if (!isSkipped(pick)) yield choiceOf(pick);
    while (!places && result.fallback && !isFull()) {
      const next = result.fallback.next();
      if (next.done) return;
      if (!isSkipped(next.value)) yield choiceOf(next.value);
    }
  }

  function* filling({ picks: first, fallback }: ReturnType<typeof selectWork>, places: Placing): Generator<Picked> {
    if (fallback) for (const { work, place } of startOrder<Work>(first, fallback, places, roomNow)) yield { ...work, filled: place === "cloud" };
  }

  // A start that came to nothing is tried again at once by the overseer, and only after a while by itself.
  function failedLately(workers: readonly Worker[]): (pick: Picked) => boolean {
    const now = deps.now().getTime();
    const last = new Map(workers.map((worker) => [rowKey({ spec: worker.spec, phase: worker.target }), worker]));
    const failed = new Map([...last].filter(([, { state, leftAt = 0, cloud }]) => state === "withdrawn" && !cloud?.superseded && now - leftAt < TRY_AGAIN_MS));
    return (pick) => { const worker = failed.get(rowKey(pick)); return worker !== undefined && (!worker.cloud?.filled || pick.filled === true); };
  }

  function isFull(): boolean {
    const now = crews.store.read();
    const run = now.runs.find(({ id }) => id === pass.run);
    return !run || fullCrew(now, run, { kind: "execute" }) !== undefined;
  }

  function roomNow(): Room {
    const { runs, workers } = crews.store.read(), run = runs.find(({ id }) => id === pass.run);
    return { here: isFull() ? 0 : 1, cloud: run ? roomInCloud(workers, run, deps, crews.hub).free : 0 };
  }

  const startsWork = ({ run }: CrewFacts) => !pass.noLaunch && crews.heldUp === undefined && run.state === "running";

  // Workers save all the time. A crew without room doesn't wait for that.
  function canStart(): boolean {
    const { here, cloud } = roomNow();
    return here > 0 || cloud > 0 || crews.store.read().workers.some(({ run, moveToCloud }) => run === pass.run && moveToCloud !== undefined);
  }

  function choiceOf(pick: Picked): Choice {
    const { spec, phase } = pick, cloud = pick.move ? true : pick.filled ? "filled" as const : undefined;
    const binding = pick.filled && decided ? refillDestination(decided.facts.run) : pick.move?.worker.moveToCloud?.destination;
    const host = cloud ? binding?.host ?? "claude" : appOf(by);
    const profile = pick.move ? { home: binding?.home ?? deps.claudeHome, source: pick.move.worker.id } : binding && { home: binding.home };
    picks.set(rowKey(pick), { ...pick, facts: decided && startFacts(decided.world, pick) });
    return { project: crews.project, host, ...(profile && { profile }), kind: "execute", spec, target: phase, title: launchTitle(spec, "execute", phase), ...(cloud && { cloud }) };
  }

  function finishIfDone({ run, questions }: CrewFacts, world: TickWorld, { unlanded, closed }: AtWork): boolean {
    const { spec } = run;
    const isOut = (rows: Pick<Crews, "workers">) => workersOfRun(rows, run).some(occupies);
    if (spec === undefined || releaseIn(world, spec) || isOut(crews.store.read()) || questions.some(({ answer }) => answer === undefined)) return false;
    if (pendingDocumentWork(crews.hub.db, crews.project, spec)) return false;
    // Open setup is no obligation of the crew's, but it goes on with what it would start by itself.
    const state = world.states.get(spec);
    if (state && world.nodes && readySet(state, world.nodes).ready.some((phase) => {
      const work = { spec, phase: phase.id };
      return startsByItself(spec, phase) && !closed.stopped(work) && !closed.stoodDown(work);
    })) return false;
    const missing = completionProblem(spec, { ...world, unlanded }, root, deps);
    if (missing && missing !== "unfinished phase") report.forYou.push(`${spec} held · ${missing}`);
    if (missing) return false;
    const saved = crews.store.change((rows) => isOut(rows) ? { ok: false, reason: "a worker started meanwhile" } : changeRun(rows, run.id, (now) => finish(now, by, deps.now().getTime())));
    if (saved.ok) report.done.push(finishedLine(spec, world.plans));
    return saved.ok;
  }

  function inspect(facts: CrewFacts, world: TickWorld, { holds }: AtWork) {
    const { run } = facts;
    if (run.spec === undefined) return { unread: [] };
    let seen = inspectionOf(facts);
    if (!background && !decided) {
      const { note, problem: stale } = recordInspection(seen, world, run.spec, holds, pass.inspected);
      if (stale) report.forYou.push(stale);
      const saved: Result<void> = note === seen.note ? { ok: true, value: undefined } : remember(crews.hub, by, run.id, { plan: note });
      if (saved.ok) seen = { ...seen, note };
    }
    return { unread: uninspected(seen, world, run.spec), toRead: inspectionLine(seen, world, run.spec, holds) };
  }

  const starting: Pick<LaunchWorld, "toldTo" | "objection"> = {
    toldTo(worker) {
      const pick = pickOf(worker), work = pick?.facts?.work;
      return { hold: false, notes: notesFor(pick), ...(work && { work }), ...(pick?.mergeBack && { mergeBack: true }) };
    },
    async objection(worker, remember) {
      const pick = pickOf(worker);
      if (!pick || !decided) return "nobody chose it";
      const { world } = decided, missing = pick.move && (moveProblem(crews.store.read(), worker, worker.cloud?.profile) ?? unavailable(worker.host, deps) ?? missingSetup(root, deps));
      const against = pick.filled ? againstFilling(worker) : missing;
      if (against) return against;
      return secondLook({ root, crews, deps, remember, observe: boards.observe, check: startCheck({ root, deps, request: { subCommand: "execute", spec: pick.spec, target: pick.phase, hold: false, notes: [],
        picked: { facts: pick.facts, handoff: world.handoffs?.get(rowKey(pick)), ...(pick.mergeBack && { mergeBack: true }), ...(pick.move && { toCloud: true }) } } }) }, worker);
    },
  };
  // Its folder took a while. The number can be lower by now, the week's limit near, or somebody never arrived.
  function againstFilling(worker: Worker): string | undefined {
    const now = crews.store.read(), run = now.runs.find(({ id }) => id === pass.run);
    if (!run) return "its crew is gone";
    const before = now.workers.filter(({ id, madeAt }) => id !== worker.id && madeAt <= worker.madeAt);
    const phase = decided?.world.states.get(worker.spec)?.phases.find(p => p.id === worker.target);
    return changedRefill(run, worker) ?? fullCloud(now, run, 0) ?? roomInCloud(before, run, deps, crews.hub).held
      ?? missingSetup(root, deps) ?? blockedThere(root, crews, deps, worker, phase);
  }
  // What the user said when it was moved or brought back.
  function notesFor(pick: Picked | undefined): readonly string[] {
    const closed = decided?.others.closed;
    return pick && closed ? closed.movesToCloud(pick)?.notes ?? closed.last(pick)?.cloud?.leaves?.notes ?? [] : [];
  }
  const pickOf = ({ spec, target }: Worker) => picks.get(rowKey({ spec, phase: target }));

  return { choose, starting, decided: () => decided, problem: () => problem };
}
