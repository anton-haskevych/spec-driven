import { digest } from "../../core/digest";
import { gitAt } from "../../core/git";
import { factsOf, specCrewsBeside } from "../../crew/crew-facts";
import { tick, type Looked, type Tried } from "../../crew/actions/tick";
import type { CrewDeps } from "../../crew/deps";
import { endLine } from "../../crew/ended-work";
import { crewOn, workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { nameOf, occupies, startsAtOnce, takesSlot, type Worker } from "../../crew/rules/crews";
import { lookIn, lookOf, lookText, type LastLook } from "../../crew/last-look";
import { readChats, unnotedLine } from "../../crew/overseer/read-chats";
import { heardIn } from "../../crew/heard-note";
import { hear, leftMark, type Findings, type Heard } from "../../crew/rules/heard";
import { freeSlots } from "../../crew/rules/slots";
import { standstillMark } from "../../crew/rules/standstill";
import { resumeStep, strangerRefusal } from "../../crew/rules/takeover";
import { giveUpStep } from "../../crew/rules/worker-life";
import { needOf } from "../../crew/rules/worker-need";
import { dropUnsaid, remember, unsaidIn } from "../../crew/run-notes";
import { releaseEndedClaims, removeEndedSessions, type Released } from "../../crew/settle-ended";
import { CREW_TICK_USAGE, parseTickArgs } from "../../crew/short-command";
import { needLines, waitingLine } from "../../crew/tick-step";
import { watchedOnTick } from "../../crew/watch-crew";
import { cloudSight } from "../../crew/cloud-sight";
import { cloudStep } from "../../crew/cloud-standing";
import { knownWorker } from "../../crew/worker-ports";
import { loadBoardInputs } from "../../board/load";
import { launchedLine } from "../../launch/title";
import type { QuestionRow } from "../../questions/list";
import { ownSessionId } from "../../sessions/own";
import { bringUpToDate } from "../../sync/bring-up-to-date";
import { hearKept } from "../../workspaces/kept-folders";
import { crewBoard, type CrewPass, type Decided } from "./crew-board";
import { isCloudHeld } from "./cloud-filling";
import { heldLine } from "./cloud-moves";
import { awayLine } from "./away-summary";
import { cloudAddress, startedInCloud } from "./launch-in-cloud";
import { carryCloudWork, type BroughtHome } from "./cloud-ports";
import { crewWorkers, workerWorld, type CrewWorkers } from "./crew-workers";
import { limitLine } from "./known-limit";
import { leaderlessLines } from "./leaderless-crews";
import { standstillLine } from "./standstill-line";
import { tellWorkers, tickAnswer } from "./tell-workers";
import type { Report } from "./tick-world";
import { systemBoards } from "./tick-ports";
import { renderTick, unavailable, type SchedulingResult } from "./tick-result";

// `crew tick`: looks after every worker, starts what can start and tells the overseer what it needs to know.

type Boards = CrewPass["boards"];

// The folder of a new worker takes a while, and the remote is asked again after it. A session that is asking already can take
// as long as its lease.
const PATIENCE_MS = 45_000;

export const crewBoards = (root: string, deps: CrewDeps): Boards => ({
  ...systemBoards(root, deps),
  observe: deps.observeBoard ?? (async (after) => {
    const now = () => deps.now().getTime();
    const current = await bringUpToDate(root, deps, { now, ...(after !== undefined && { after, patience: PATIENCE_MS }) });
    if (after !== undefined && !current) return { ok: false, reason: "nobody could read the remote since it was picked" };
    return loadBoardInputs(root, { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now());
  }),
});

export async function tickCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, boards: Partial<Boards> = {}): Promise<string> {
  const flags = parseTickArgs(args);
  if (!flags) return `usage: ${CREW_TICK_USAGE}`;
  const { spec, noLaunch, inspected } = flags;
  const by = ownSessionId(deps.env);
  if (!by) return "crew tick: cannot identify the calling overseer";
  const run = crewOn(crews.store.read(), crews, spec);
  if (!run) return `crew tick: ${spec ? `${spec} has no crew` : "there is no crew for the whole board"}. Next: crew start${spec ? ` --spec ${spec}` : ""}`;
  const refused = strangerRefusal(run, by);
  if (refused) return `crew tick: ${refused}`;
  const pass: CrewPass = { root, crews, deps, run: run.id, by, background: false, noLaunch, boards: { ...crewBoards(root, deps), ...boards }, ...(inspected !== undefined && { inspected }) };
  const result = await crewPass(pass);
  // Last, because saying it once uses it up.
  if (result.kind === "scheduled") {
    result.report.forYou.push(...hearKept(gitAt(root, deps.runner)));
    const unnoted = unnotedLine(await readChats(crews.hub, run.id, deps.chatOf), spec);
    if (unnoted) result.report.done.push(unnoted);
  }
  return renderTick(result, spec);
}

// One pass for one crew.
export async function crewPass(pass: CrewPass): Promise<SchedulingResult> {
  const { root, crews, deps, by, background, noLaunch } = pass;
  const { store, heldUp } = crews;
  const report: Report = { done: [], forYou: heldUp === undefined ? [] : [heldUp] };
  const board = crewBoard(pass, report);
  const workers = crewWorkers(crews, root, deps, board.starting);
  const wordsOf = async (worker: Worker) => worker.session === undefined ? undefined : workers.hostOf(worker).lastWords(knownWorker(worker));
  let listed = new Map<string, string>();
  let home: BroughtHome = { waits: false, tips: new Map(), answersWait: () => false };
  const { looked, tried } = await tick({
    by, store, workers, async carry() { home = await carryCloudWork(pass, workers, report); }, newId: () => crypto.randomUUID(), atOnce: startsAtOnce(factsOf(crews, pass.run).run),
    async settle(looked) {
      listed = await removeEndedSessions(looked, workers);
      const released = await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
      deps.sweepFolders?.(root);
      report.done.push(...released.done);
      report.forYou.push(...released.waiting, ...stoppedFor(crews, pass.run, released));
    },
    choose: (rows) => board.choose(rows, { seen: workers.seen, wordsOf }),
  }, pass.run);
  const about = tickAnswer(await tellWorkers({ crews, deps, by, run: factsOf(crews, pass.run).run, workers }), deps.now().getTime());
  report.done.push(...about.done);
  report.forYou.push(...about.forYou);
  const decided = board.decided();
  // What ended is told by the next tick then.
  if (!decided) return unavailable([...report.done, `crew tick: ${board.problem() ?? "the board can't be read"}`].join("\n"));
  const facts = factsOf(crews, pass.run);
  const { run, notes } = facts;
  const before = heardIn(notes.told);
  const own = workersOfRun(facts.crews, run);
  const justTried = new Set(tried.map(({ choice }) => choice.title));
  const left = own.filter((worker) => !occupies(worker));
  // A start that came to nothing again and again is one line.
  const lastOf = new Map(left.map((worker) => [worker.title, worker]));
  const ends = left.filter((worker) => !before?.left.includes(leftMark(worker))
    && !(worker.state === "withdrawn" && (!worker.cloud || worker.cloud.filled) && (justTried.has(worker.title) || lastOf.get(worker.title) !== worker)));
  const now = deps.now().getTime(), lines = new Map<string, string>();
  for (const worker of ends) {
    const words = await wordsOf(worker), still = listed.get(worker.id);
    lines.set(worker.id, endLine(worker, { world: decided.world, root, runner: deps.runner, closed: decided.others.closed, ...(words && { words }), ...(still && { listed: still }) }));
  }
  const sight = cloudSight(crews.hub, deps.runner), away = background ? undefined : awayLine({ since: before?.at, now, own, endOf: (worker) => lines.get(worker.id) ?? "has ended", stepOf: (worker) => cloudStep(worker, sight),
    tasksOf: ({ spec, target }) => decided.world.phaseTasks?.(spec, target) });
  if (away) report.done.unshift(away);
  report.done.push(...ends.filter(({ cloud }) => !away || !cloud).flatMap(({ id }) => lines.get(id) ?? []));
  report.forYou.push(...own.flatMap((worker) => needsOf(worker, looked, workers)));
  if (run.spec === undefined && decided.world.sessions.ok) report.forYou.push(...leaderlessLines(facts.crews, specCrewsBeside(facts.crews, run), decided.world.sessions.value, by));
  const stays = decided.stays();
  if (stays) (run.workers > 0 ? report.done : report.forYou).push(stays);
  const starts = startReport(tried, own, deps);
  report.done.push(...starts.done);
  report.forYou.push(...starts.forYou, ...decided.waits());
  if (starts.capacity) report.forYou.push(...silentElsewhere(looked, run.id, workers.seen, workerWorld(crews, deps).folderOf));
  if (run.state === "paused") report.done.push(`This crew is paused, so nothing new starts. ${resumeStep(run)}`);
  if (noLaunch && run.state === "running") report.done.push("Scheduling skipped (--no-launch). Use a normal crew tick to fill free slots while the run is active.");
  // Said for one time only. A background tick leaves them, and wakes the overseer for them.
  const kept = unsaidIn(crews.hub, pass.run), unsaid = kept.ok ? kept.value : [];
  if (!background) {
    report.forYou.unshift(...unsaid);
    dropUnsaid(crews.hub, pass.run, unsaid);
  }
  const { capacity, uncertain, started } = starts;
  const mark = standstillMark({ state: run.state, before: workersOfRun(decided.facts.crews, run), now: own, waits: capacity || noLaunch || crews.heldUp !== undefined });
  const standstill = mark === undefined ? undefined : { mark, line: standstillLine(decided, report.forYou.length > 0) };
  const { fresh, reviewsChanged, saved } = remembered(pass, { before, decided, own, left, open: [...report.forYou, ...background ? unsaid : [], ...background ? ends.filter(({ cloud }) => cloud).map((worker) => `left the cloud ${leftMark(worker)}`) : []], standstill, capacity, tips: home.tips, unanswered: about.waits || home.waits || home.answersWait() || own.some(waitsForAnswer), tried, workers });
  if (reviewsChanged && !background) report.forYou.push("Held PR review changed. Check the current head and review before acting.");
  if (standstill) report.forYou.push(standstill.line);
  if (saved) report.forYou.push(`What was told could not be saved: ${saved}`);
  const pending = [...decided.questions];
  return { kind: "scheduled", report, started, reconciled: ends.length, capacity, uncertain, pending, complete: decided.finished,
    questions: background ? [] : pending.filter((row) => fresh.has(questionKey(row))) };
}

// Its host may know more in a while. One in the cloud answers with a push, and the wait watches for that.
const waitsForAnswer = (worker: Worker) => occupies(worker) && !worker.cloud && (worker.state === "uncertain" || worker.message !== undefined);

// A crew names those it would work on otherwise.
function stoppedFor(crews: ProjectCrews, id: string, { stopped }: Released): string[] {
  const { run, crews: all } = factsOf(crews, id), others = new Set(specCrewsBeside(all, run).map(({ spec }) => spec));
  return stopped.filter(({ spec }) => run.spec === undefined ? !others.has(spec) : run.spec === spec).map(({ line }) => line);
}

const questionKey = ({ spec, id, version }: QuestionRow) => digest([spec, id, version]);

interface Telling {
  before: Heard | undefined;
  decided: Decided;
  own: readonly Worker[];
  left: readonly Worker[];
  open: readonly string[];
  standstill: Findings["standstill"];
  capacity: boolean;
  unanswered: boolean;
  tips: BroughtHome["tips"];
  tried: readonly Tried[];
  workers: Pick<CrewWorkers, "seen">;
}

function remembered({ crews, deps, by, background, run }: CrewPass, { before, decided, own, left, open, standstill, capacity, unanswered, tips, tried, workers }: Telling) {
  const { world, scope, questions, finished, facts, at } = decided;
  const known = new Set(facts.crews.workers.map(({ id }) => id));
  const started = tried.flatMap(({ ran }) => "row" in ran && ran.row && !known.has(ran.row.id) ? [ran.row] : []);
  const seen = watchedOnTick(own, workers.seen);
  const approvals = own.flatMap(w => occupies(w) && w.cloud?.waitingFor ? [digest([w.id, w.cloud.turn])] : []);
  const last = lookIn(facts.notes.seen);
  const look: LastLook = { ...lookOf({ facts: { ...facts, crews: { ...facts.crews, workers: [...facts.crews.workers, ...started] } }, workers: seen, world, scope, at, before: last }), tips: new Map([...last?.tips ?? [], ...tips]),
    ...(capacity && { slotsFree: freeSlots(crews.store.read()).length }), ...(unanswered && { unanswered }), ...((decided.cloudHeld || isCloudHeld(deps)(factsOf(crews, run))) && { cloudHeld: true as const }) };
  const reviews = [...look.reviews].sort();
  const retry = capacity || unanswered || crews.heldUp !== undefined;
  const { heard, fresh, reviewsChanged } = hear(before, { by, background, retry, approvals, now: deps.now().getTime(), left: left.map(leftMark), open: [...questions.map(questionKey), ...open.map(digest)], standstill, ...(reviews.length && { reviews: digest(reviews) }) });
  // A finished crew hears nothing more.
  const saved = finished ? undefined : remember(crews.hub, by, run, { told: JSON.stringify(heard), seen: lookText(look) });
  return { fresh, reviewsChanged, saved: saved && !saved.ok ? saved.reason : undefined };
}

function needsOf(worker: Worker, looked: readonly Looked[], { seen }: Pick<CrewWorkers, "seen">): string[] {
  const { id, title, state, message, astray, closing } = worker;
  const named = { id: knownWorker(worker).id, title };
  if (astray) return [`Needs you: ${title} · ${named.id} ${closing?.takenOver ? "still runs, and the user gave its phase to another session" : "was resumed after it ended, and its place was taken"}. Close that session`];
  if (!occupies(worker) || state === "starting") return [];
  if (worker.cloud?.waitingFor) return needLines(named, worker, { kind: "person", waitingFor: worker.cloud.waitingFor });
  const ran = looked.find((each) => each.worker.id === id)?.ran;
  if (ran?.kind === "failed") return [waitingLine(named, ran.reason)];
  const settling = state === "uncertain" || message;
  // It confirms a message with a commit. Until then there is nothing to do, and nothing to say.
  if (message && worker.cloud) return [];
  if (settling) return ran?.kind === "waiting" ? [waitingLine(named, ran.reason)] : [];
  const now = seen.get(id);
  return now ? needLines(named, worker, needOf(now)) : [];
}

// They keep slots that this crew waits for, and maybe no crew looks after them.
function silentElsewhere(looked: readonly Looked[], own: string, seen: CrewWorkers["seen"], folderOf: (worker: Worker) => string | undefined): string[] {
  return looked.map(({ worker }) => worker).filter((worker) => occupies(worker) && takesSlot(worker) && worker.run !== own && needOf(seen.get(worker.id) ?? { liveness: { kind: "running" } }).kind === "unknown")
    .map((worker) => `Nobody can tell whether the worker on ${nameOf(worker)} still runs, and it keeps a slot. ${giveUpStep(worker, folderOf(worker))}.`);
}

function startReport(tried: readonly Tried[], own: readonly Worker[], deps: CrewDeps) {
  const result = { done: [] as string[], forYou: [] as string[], started: [] as { id: string; title: string }[], uncertain: [] as string[], capacity: false };
  for (const { choice: { title, spec, target }, ran } of tried) {
    const row = "row" in ran ? ran.row : undefined;
    if (row?.state === "started") {
      const { id } = knownWorker(row);
      result.started.push({ id, title });
      result.done.push(row.cloud ? startedInCloud(row, deps) : launchedLine(id, title));
      if (row.cloud) result.done.push(limitLine(deps, row.host, row.cloud.profile?.home));
    } else if (ran.kind === "waits") {
      result.capacity = true;
      result.done.push(`${spec} ${target} waits for a slot: ${ran.reason}`);
    } else if (row?.state === "withdrawn" && row.cloud?.filled) {
      result.forYou.push(`${spec} ${target} did not start in the cloud: ${row.leftWhy}. The crew goes on by itself, ${row.sentAt === undefined ? "here when it has a place" : "with this phase here"}`);
    } else if (row?.state === "withdrawn" && row.cloud) {
      const command = `crew launch execute ${spec} ${target}`;
      result.forYou.push(row.sentAt === undefined ? `Needs you: ${spec} ${target} was moved to the cloud and can't start there: ${row.leftWhy}. The ticks try again. To go on here instead: ${command}` : `${heldLine({ spec, phase: target })}. The reason: ${row.leftWhy}`);
    } else if (row?.state === "withdrawn") {
      result.forYou.push(`${spec} ${target} not launched: ${row.leftWhy}`);
    } else if (ran.kind === "waiting") {
      result.uncertain.push(`${spec}#${target}`);
      result.forYou.push(waitingLine({ title }, `nobody knows yet whether its start arrived (${ran.reason}). ${row?.cloud ? cloudAddress(row, deps) + " · phase kept" : "Its slot is kept"}`));
    } else if ("reason" in ran && !own.some((worker) => occupies(worker) && worker.title === title)) result.done.push(`${spec} ${target} not launched: ${ran.reason}`);
  }
  return result;
}
