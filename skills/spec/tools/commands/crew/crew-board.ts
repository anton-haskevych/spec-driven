import { rowKey } from "../../core/row-key";
import type { Result } from "../../core/result";
import { atWorkNow } from "../../crew/at-work";
import type { Choice } from "../../crew/actions/tick";
import { closedWork, type ClosedWork } from "../../crew/closed-work";
import { completionProblem } from "../../crew/completion";
import type { CrewDeps } from "../../crew/deps";
import type { AtWork } from "../../crew/held-work";
import type { LaunchWorld } from "../../crew/launch-ports";
import type { Pick as Work } from "../../crew/pick";
import { inspectionLine, recordInspection, uninspected } from "../../crew/plan-inspection";
import { workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { fullCrew, occupies, type Crews, type Worker } from "../../crew/rules/crews";
import { changeRun } from "../../crew/rules/starting";
import { finish } from "../../crew/rules/takeover";
import { remember } from "../../crew/run-notes";
import { inScope, scopeWorld, type CrewScope } from "../../crew/scope";
import type { Seen } from "../../crew/worker-ports";
import { launchTitle } from "../../launch/title";
import type { QuestionRow } from "../../questions/list";
import { codexThread } from "../../runtime/identity";
import { legacyEffect } from "../../runtime/legacy-writer";
import { EditInProgress } from "../../workspaces/edit-marker";
import { askingCrew, factsOf, inspectionOf, scopeOf, termsOf, type CrewFacts } from "./asking-crew";
import { deliveryNotices } from "./delivery";
import type { ReleasingCrew } from "./releasing-crew";
import { startCheck } from "./start-check";
import type { ObserveBoard } from "./targeted-launch";
import type { Report, TickPorts, TickWorld } from "./tick";
import { releaseIn, releaseTurn } from "./tick-release";
import { selectWork } from "./tick-selection";

// What the board says to one crew in one tick: what it may start, what waits, and whether it is finished.

export interface CrewPass {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  boards: Pick<TickPorts, "world" | "lookup"> & { observe: ObserveBoard };
  run: string;
  by: string;
  // Not the overseer's own tick. It starts work and tells nobody anything.
  background: boolean;
  noLaunch: boolean;
  // The code that says which changed plans the overseer read.
  inspected?: string;
}

const TRY_AGAIN_MS = 5 * 60_000;

interface Asked {
  seen: ReadonlyMap<string, Seen>;
  wordsOf(worker: Worker): Promise<string | undefined>;
}

export interface Decided {
  world: TickWorld;
  scope: CrewScope;
  others: AtWork;
  finished: boolean;
  questions: readonly QuestionRow[];
  // Board edits it waits for, by name, and the starts that were called off for one.
  edits: ReadonlyMap<string, string>;
  calledOff: ReadonlySet<string>;
  // Why work waits. It can still grow while other work is tried in place of what could not start.
  waits(): string[];
}

export function crewBoard(pass: CrewPass, report: Report) {
  const { root, crews, deps, boards, by, background } = pass;
  const { runner } = deps;
  const picks = new Map<string, Work>();
  const edits = new Map<string, string>();
  const calledOff = new Set<string>();
  let decided: Decided | undefined;
  let problem: string | undefined;

  async function read(facts: CrewFacts): Promise<TickWorld | undefined> {
    const loaded = await boards.world(facts.run.spec);
    problem = !loaded.ok ? loaded.reason : loaded.value.sessions.ok ? undefined : `can't read sessions (${loaded.value.sessions.reason}); acting on nothing`;
    return loaded.ok && !problem ? loaded.value : undefined;
  }

  // A release the user asked for goes first. It can change the board this tick decides from.
  async function afterRelease(world: TickWorld, facts: CrewFacts): Promise<TickWorld | undefined> {
    const { run } = facts;
    if (!releaseIn(world, run.spec)) return world;
    const step = await legacyEffect(root, runner, () => releaseTurn({ root, spec: run.spec, crew: () => releasing(factsOf(crews, run.id), crews, by), deps, world, running: run.state === "running", background }));
    if (!step.ok) report.forYou.push(`Release of ${run.spec} · ${step.reason}. The next tick tries again.`);
    if (!step.ok) return world;
    report.done.push(...step.value.done);
    report.forYou.push(...step.value.forYou);
    return step.value.wrote ? read(facts) : world;
  }

  async function choose(rows: Crews, { seen, wordsOf }: Asked): Promise<Iterable<Choice>> {
    const facts = factsOf(crews, pass.run, rows);
    const { run } = facts;
    const loaded = await read(facts);
    const fresh = loaded && await afterRelease(loaded, facts);
    if (!fresh) return [];
    const scope = scopeOf(facts, fresh.layouts);
    const world = scopeWorld(fresh, scope);
    if (world.planChange) report.done.push(world.planChange);
    const workers = rows.workers.filter(({ project }) => project === run.project);
    const inPlay = [...world.ready, ...closedWork({ ok: true, value: workers }, []).again, ...run.spec === undefined ? [] : [{ spec: run.spec }]].map(({ spec }) => spec).filter((spec) => inScope(spec, scope));
    const others = atWorkNow({ workers, seen, world, specs: inPlay, root, runner });
    const terms = termsOf(facts);
    const finished = run.state === "running" && finishIfDone(facts, world, others);
    if (run.state === "running") report.forYou.push(...deliveryNotices({ world, run: terms, scope, unlanded: others.unlanded, lookup: boards.lookup, assigned: workers.filter(occupies) }));
    const { unread, toRead } = inspect(facts, world, others);
    const words = await wordsOfStopped(world, others.closed, wordsOf);
    const busy = workersOfRun(rows, run).filter((worker) => occupies(worker) && worker.kind === "execute").length;
    const result = selectWork({ world, run: terms, unread, projectDir: root, deps, scope, paused: pass.noLaunch || run.state !== "running" || finished,
      holds: others.holds.filter(({ target }) => target.kind === "execute"), awaited: others.awaited, slots: Math.max(0, run.workers - busy), edits, closed: others.closed, lastWords: (worker) => words.get(worker) });
    decided = { world, scope, others, finished, questions: result.questions, edits, calledOff, waits: () => [...result.notices, ...toRead ? [toRead] : [], ...result.reasons] };
    return choicesOf(result, background ? failedLately(workers) : new Set());
  }

  function* choicesOf({ picks: first, fallback }: ReturnType<typeof selectWork>, skipped: ReadonlySet<string>): Generator<Choice> {
    for (const pick of first) if (!skipped.has(rowKey(pick))) yield choiceOf(pick);
    while (fallback && !isFull()) {
      const next = fallback.next();
      if (next.done) return;
      if (!skipped.has(rowKey(next.value))) yield choiceOf(next.value);
    }
  }

  // A start that came to nothing is tried again at once by the overseer, and only after a while by itself.
  function failedLately(workers: readonly Worker[]): Set<string> {
    const now = deps.now().getTime();
    const last = new Map(workers.map((worker) => [rowKey({ spec: worker.spec, phase: worker.target }), worker]));
    return new Set([...last].filter(([, { state, leftAt = 0 }]) => state === "withdrawn" && now - leftAt < TRY_AGAIN_MS).map(([key]) => key));
  }

  function isFull(): boolean {
    const now = crews.store.read();
    const run = now.runs.find(({ id }) => id === pass.run);
    return !run || fullCrew(now, run, "execute") !== undefined;
  }

  function choiceOf(pick: Work): Choice {
    const { spec, phase } = pick;
    picks.set(rowKey(pick), pick);
    return { project: crews.project, host: codexThread(by) === undefined ? "claude" : "codex", kind: "execute", spec, target: phase, title: launchTitle(spec, "execute", phase) };
  }

  function finishIfDone({ run, questions }: CrewFacts, world: TickWorld, { unlanded }: AtWork): boolean {
    const { spec } = run;
    const isOut = (rows: Pick<Crews, "workers">) => workersOfRun(rows, run).some(occupies);
    if (spec === undefined || releaseIn(world, spec) || isOut(crews.store.read()) || questions.some(({ answer }) => answer === undefined)) return false;
    const missing = completionProblem(spec, { ...world, unlanded }, root, deps);
    if (missing && missing !== "unfinished phase") report.forYou.push(`${spec} held · ${missing}`);
    if (missing) return false;
    const saved = crews.store.change((rows) => isOut(rows) ? { ok: false, reason: "a worker started meanwhile" } : changeRun(rows, run.id, (now) => finish(now, by, deps.now().getTime())));
    if (saved.ok) report.done.push(`Finished: ${spec} has no open phase and no session out; run ended`);
    return saved.ok;
  }

  // Only the overseer's own tick says that a plan was read. A background one holds what changed.
  function inspect(facts: CrewFacts, world: TickWorld, { holds }: AtWork) {
    const { run } = facts;
    if (run.spec === undefined) return { unread: [] };
    let seen = inspectionOf(facts);
    if (!background) {
      const { note, problem: stale } = recordInspection(seen, world, run.spec, holds, pass.inspected);
      if (stale) report.forYou.push(stale);
      const saved: Result<void> = note === seen.note ? { ok: true, value: undefined } : remember(crews.hub, by, run.id, { plan: note });
      if (saved.ok) seen = { ...seen, note };
    }
    return { unread: uninspected(seen, world, run.spec), toRead: inspectionLine(seen, world, run.spec, holds) };
  }

  const launches: Pick<LaunchWorld, "toldTo" | "objection"> = {
    toldTo: (worker) => ({ hold: false, notes: [], ...(pickOf(worker)?.mergeBack && { mergeBack: true }) }),
    // Another session may have changed the board while the folder was made.
    async objection(worker) {
      const pick = pickOf(worker);
      if (!pick || !decided) return "nobody chose it";
      const { world } = decided;
      const check = startCheck({ root, deps, request: { subCommand: "execute", spec: pick.spec, target: pick.phase, hold: false, notes: [],
        picked: { edges: world.states.get(pick.spec)?.phases.find(({ id }) => id === pick.phase)?.edges, handoff: world.handoffs?.get(rowKey(pick)), ...(pick.mergeBack && { mergeBack: true }) } } });
      const checked = checkedAgain(check(await boards.observe(), askingCrew(factsOf(crews, pass.run)), worker.cwd), worker);
      if (!(checked instanceof EditInProgress)) return checked;
      edits.set(checked.name, checked.fingerprint);
      calledOff.add(worker.id);
      return checked.reason;
    },
  };
  const pickOf = ({ spec, target }: Worker) => picks.get(rowKey({ spec, phase: target }));

  function checkedAgain(answer: ReturnType<ReturnType<typeof startCheck>>, worker: Worker): string | EditInProgress | undefined {
    if (typeof answer === "string") return answer;
    const workers = crews.store.read().workers.filter(({ id, project }) => id !== worker.id && project === worker.project);
    const selection = answer.decide(atWorkNow({ workers, seen: new Map(), world: answer.world, specs: [worker.spec], root, runner }));
    if (typeof selection === "string" || selection instanceof EditInProgress) return selection;
    const { branch, tree } = selection;
    return branch === worker.branch && (!tree || tree === worker.cwd) ? undefined : `expected ${branch}${tree ? ` in ${tree}` : ""} but placed ${worker.branch} in ${worker.cwd}`;
  }

  return { choose, launches, decided: () => decided, problem: () => problem };
}

function releasing(facts: CrewFacts, { store }: ProjectCrews, by: string): ReleasingCrew {
  const { run } = facts;
  return { runner: run.runner, sentFor: askingCrew(facts).sentFor, isOurs: () => store.read().runs.some(({ id, overseer, state }) => id === run.id && overseer === by && state === "running") };
}

// What the last worker of each phase that is not started again said.
async function wordsOfStopped({ ready }: TickWorld, closed: ClosedWork, wordsOf: Asked["wordsOf"]): Promise<Map<Worker, string>> {
  const words = new Map<Worker, string>();
  for (const { spec, phase } of ready) {
    const last = phase !== undefined && closed.stopped({ spec, phase }) ? closed.last({ spec, phase }) : undefined;
    const said = last && await wordsOf(last);
    if (last && said) words.set(last, said);
  }
  return words;
}
