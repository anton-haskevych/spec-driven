import { existsSync } from "node:fs";
import { gitAt } from "../../core/git";
import type { Seamed } from "../../core/git-seams";
import { processGone, processHolder } from "../../core/pid-file";
import { leasePush, NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { carryAll, cloudWorkersFor, type Carried, type CarryPorts } from "../../crew/actions/carry-cloud";
import type { MessagePorts } from "../../crew/actions/message";
import { deliverPhase } from "../../crew/deliver-lane";
import type { CrewDeps } from "../../crew/deps";
import { landOnPhaseBranch } from "../../crew/land-cloud";
import type { ProjectCrews } from "../../crew/project-crews";
import { readCloudBranch } from "../../crew/read-cloud-branch";
import { isLeavingDue } from "../../crew/rules/cloud-step";
import { cloudKey, occupies, type Worker } from "../../crew/rules/crews";
import { ask, closeQuestion, keepUnsaid, NOBODY_ASKS, questionsOf } from "../../crew/run-notes";
import { waitingLine } from "../../crew/tick-step";
import { bookkeeping } from "../../hub/change";
import type { Hub } from "../../hub/open";
import type { PhaseDeps, PhaseWriter } from "../../plan/phase-writer";
import { planWriteProblem, publishedPlansNow, readPlansAt } from "../../plan/read-plans";
import { boardSeen } from "../../plan/record-note";
import { recordPortsOf } from "../../sync/write-ports";
import { madeBy, sendFirst } from "../../plan/send-first";
import { guardedWrite } from "../../runtime/write-guard";
import { pushedBranch } from "../../sync/cloud-tips";
import type { QuestionNow } from "../../crew/actions/talk-to-cloud";
import { cloudBoard, questionOnBoard } from "./cloud-board";
import { folderFinder } from "./worker-observation";
import { phaseContext } from "../phase/context";
import { inItsName, phaseBranchOf } from "./in-its-name";
import type { Report } from "./tick-world";

// What a crew does for its workers in Claude's cloud, with this computer's Git, board and hub.

interface Carrying {
  crews: ProjectCrews;
  deps: CrewDeps & Seamed;
  run: string;
  by: string;
}

// Longer than a tick may take.
const TURN_MS = 30 * 60_000;

export interface BroughtHome {
  // Something waits, so somebody should look again soon.
  waits: boolean;
  // Which commit of each worker this went by.
  tips: ReadonlyMap<string, string>;
  // Somebody answered a question after this looked, so somebody should look again soon. Asked at the end of the tick.
  answersWait(): boolean;
}

// Brings home what they pushed. Without a cloud worker nothing is asked and nothing is built.
export async function carryCloudWork(carrying: Carrying, workers: MessagePorts & { folderOf: ReturnType<typeof folderFinder> }, report: Report): Promise<BroughtHome> {
  const { crews, deps, run, by } = carrying;
  if (!cloudWorkersFor(crews.store.read(), run, deps.now().getTime()).length) return { waits: false, tips: new Map(), answersWait: () => false };
  const folderOf = workers.folderOf;
  const ports = cloudPorts(carrying, workers, folderOf);
  for (const worker of cloudWorkersFor(crews.store.read(), run, deps.now().getTime())) if (occupies(worker) && makeFolderAgain(worker, folderOf(worker), deps))
    ports.report(worker, `its folder ${worker.cwd} was gone and was made again from its branch`);
  const done = await guardedWrite(() => carryAll(ports, { store: crews.store, by, run }));
  const waiting = done.ok ? done.value.flatMap(whatWaits) : [`Nothing of the cloud workers was brought home: ${done.reason}`];
  report.forYou.push(...waiting);
  const isAnswered = (worker: Worker) => { if (worker.cloud?.waitingFor) return false; const question = worker.cloud?.question; return question !== undefined && (question.pending || question.answerNumber === undefined) && ports.questionNow(worker, question).kind === "answered"; };
  return { waits: waiting.length > 0, answersWait: () => cloudWorkersFor(crews.store.read(), run, deps.now().getTime()).some((worker) => occupies(worker) && isAnswered(worker)), tips: new Map((done.ok ? done.value : []).flatMap((each) => { const tip = lookedAt(crews.hub, each); return tip === undefined ? [] : [[each.worker.id, tip]]; })) };
}

// Its work comes home through its folder, so without one it could never end.
function makeFolderAgain({ cwd, branch }: Worker, main: string | undefined, { runner }: CrewDeps): boolean {
  if (cwd === undefined || !branch || main === undefined || existsSync(cwd)) return false;
  return gitAt(main, runner).out(["worktree", "add", "-q", "--force", cwd, branch], NETWORK).ok;
}

// A message is settled by what a round saw. When carrying was ahead of that, the round that catches up has to be news. One
// whose branch couldn't be read is tried again soon anyway.
function lookedAt(hub: Hub, { worker, ran, tip }: Carried): string | undefined {
  const round = worker.cloud && pushedBranch(hub, worker.project, worker.cloud.branch), seen = round?.ok ? round.value.tip : undefined;
  const isOpen = "row" in ran && ran.row?.message !== undefined;
  return isOpen && seen !== tip ? undefined : tip ?? seen;
}

// An open message is told with the worker itself, and one that left can wait for its last look.
function whatWaits({ worker, ran }: Carried): string[] {
  if (ran.kind === "waiting" && ((ran.row.message && !ran.row.cloud?.leaves) || !occupies(ran.row))) return [];
  return ran.kind === "waiting" || ran.kind === "failed" ? [waitingLine(worker, ran.reason, "The same after several ticks: look at it yourself")] : [];
}

export function cloudPorts({ crews, deps, run, by }: Carrying, workers: MessagePorts, folderOf = folderFinder(crews)): CarryPorts {
  const { hub } = crews;
  const as = (worker: Worker): PhaseDeps & CrewDeps => inItsName(deps, worker);
  const folder = ({ cwd, title }: Worker): string => {
    if (cwd === undefined || !existsSync(cwd)) throw Error(`the folder of ${title} is gone`);
    return cwd;
  };
  const planOf = (worker: Worker) => readPlansAt(folder(worker), deps, deps.now()).joined(worker.spec);
  const writerFor = (worker: Worker): PhaseWriter => {
    const writer = phaseContext(folder(worker), as(worker)).writerFor(worker.spec);
    if (typeof writer === "string") throw Error(writer);
    return writer;
  };
  const say = ({ title }: Worker, line: string) => void keepUnsaid(hub, run, `${title} · ${line}`);
  const phaseBranch = (worker: Worker) => phaseBranchOf(crews, deps, worker, folder(worker));
  return {
    ...workers,
    takeTurn({ id }) {
      const turn = bookkeeping.takeLease(hub, `carry ${id}`, processHolder(process.pid), Date.now(), TURN_MS, processGone);
      if (!turn.ok || !turn.value) return undefined;
      const { value } = turn;
      return { giveBack: () => void bookkeeping.giveBackLease(hub, value) };
    },
    async readBranch(worker) {
      const { base, branch } = worker.cloud ?? {}, git = gitAt(folder(worker), deps.runner);
      // It never got as far as a branch, so there is nothing to bring home.
      if (!base && isLeavingDue(worker, deps.now().getTime())) return { ok: true, value: { commits: [] } };
      if (!base || !branch) return { ok: false, reason: "nobody knows where it began" };
      const listed = git.out(["ls-remote", "origin", `refs/heads/${branch}`], NETWORK), tip = listed.ok ? listed.value.split("\t")[0] : undefined;
      if (!listed.ok || !tip) return listed.ok ? { ok: true, value: { commits: [] } } : listed;
      const commits = readCloudBranch(git, { base, tip });
      return commits.ok ? { ok: true, value: { tip, commits: commits.value } } : commits;
    },
    ...cloudBoard({ deps, planOf, writerFor, mainFolder: folderOf, report: say,
      boardSeen: (worker) => boardSeen(readPlansAt(folder(worker), deps, deps.now()), worker.spec),
      changes: (worker) => recordPortsOf(gitAt(folder(worker), deps.runner), deps)?.changes }),
    publishedPhases(worker) {
      const root = folder(worker);
      const plans = publishedPlansNow(root, deps, deps.now());
      if (plans.record.kind !== "read" || !plans.record.live || planWriteProblem(root, plans, worker.spec)) return;
      return plans.joined(worker.spec)?.phases;
    },
    lastRound({ project, cloud }) {
      const round = cloud && pushedBranch(hub, project, cloud.branch);
      return round?.ok ? round.value : undefined;
    },
    isResting: ({ launch, host, cloud }) => (deps.hosts[cloudKey(host)].usage.read(cloud?.profile?.home ?? launch?.home ?? deps.claudeHome, deps.now().getTime())?.usedPercent ?? 0) >= 100,
    questionNow: (worker, { on }) => "board" in on ? questionOnBoard(planOf(worker), worker, on.board) : questionOfCrew(hub, worker, on.crew),
    async land(worker, tip) {
      const landed = landOnPhaseBranch(gitAt(folder(worker), deps.runner), tip, phaseBranch(worker));
      if (landed.kind === "done" && landed.behind) say(worker, `its work is on origin and not in ${worker.cwd} (${landed.behind})`);
      return landed;
    },
    deliver: async (worker, tip) => deliverPhase(folder(worker), worker.spec, tip, phaseBranch(worker), as(worker)),
    // Waits: next its claim goes, and its branch is deleted. No person waits for a crew's tick.
    sendSaved: (worker) => sendFirst(gitAt(folder(worker), deps.runner), as(worker), madeBy(worker.session ?? "", worker.spec)),
    ask({ spec, target, run: owner }, text) {
      if (!owner || owner !== run) return { ok: false, reason: "only its own crew can ask" };
      const asked = ask(hub, by, run, { spec, phase: target, text }, deps.now().getTime());
      const crew = crews.store.read().runs.find(({ id }) => id === run)?.spec;
      if (asked.ok) keepUnsaid(hub, run, `Needs you: ${text}\nWhen they answered: crew answer${crew ? ` --spec ${crew}` : ""} ${asked.value} "<their words>". The next tick sends it to the worker.`);
      return asked;
    },
    report: say,
    leaveQuestion(worker, answerConfirmed) {
      const { question } = worker.cloud ?? {};
      if (!question || !("crew" in question.on)) return undefined;
      if (!worker.run) return undefined;
      const settled = closeQuestion(hub, worker.run, question.on.crew, deps.now().getTime());
      if (!settled.ok) throw Error(settled.reason);
      const now = settled.value;
      return !now || now.answer === NOBODY_ASKS || answerConfirmed ? undefined : `It asked "${now.text}" and did not confirm the answer: "${now.answer}"`;
    },
    async removeBranch(worker, at): Promise<Result<void>> {
      const main = folderOf(worker), ref = `refs/heads/${worker.cloud?.branch}`;
      if (main === undefined) return { ok: false, reason: "its clone is gone" };
      // Refused: something was pushed after that, or it is gone already. Either way nobody looks again.
      const removed = leasePush(gitAt(main, deps.runner), ref, at, `:${ref}`);
      if (removed.kind === "offline") return { ok: false, reason: removed.reason };
      const listed = removed.kind === "refused" ? gitAt(main, deps.runner).out(["ls-remote", "origin", ref], NETWORK) : undefined;
      if (listed?.ok && listed.value && !listed.value.startsWith(worker.cloud?.stayed ?? "\t")) say(worker, `it pushed after it was closed. Nobody read those commits, and they are on origin/${worker.cloud?.branch}`);
      return { ok: true, value: undefined };
    },
  };
}

// Nobody saved who answered: the person who runs the crew, or its overseer.
function questionOfCrew(hub: Hub, { run = "" }: Worker, number: number): QuestionNow {
  const asked = questionsOf(hub, run), found = asked.ok ? asked.value.find((each) => each.number === number) : undefined;
  return found?.answer === undefined ? { kind: "open" } : { kind: "answered", question: found.text, words: found.answer };
}
