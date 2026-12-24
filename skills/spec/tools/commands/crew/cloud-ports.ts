import { existsSync } from "node:fs";
import { isGateItem } from "../../core/gate";
import { gitAt } from "../../core/git";
import type { Seamed } from "../../core/git-seams";
import { processGone, processHolder } from "../../core/pid-file";
import { leasePush, NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { isoTimestamp } from "../../core/schedule";
import { carryAll, cloudWorkersFor, type Carried, type CarryPorts } from "../../crew/actions/carry-cloud";
import type { MessagePorts } from "../../crew/actions/message";
import { deliverPhase } from "../../crew/deliver-lane";
import type { CrewDeps } from "../../crew/deps";
import { landOnPhaseBranch } from "../../crew/land-cloud";
import type { ProjectCrews } from "../../crew/project-crews";
import { readCloudBranch } from "../../crew/read-cloud-branch";
import { occupies, type Worker } from "../../crew/rules/crews";
import { ask } from "../../crew/run-notes";
import { waitingLine } from "../../crew/tick-step";
import { bookkeeping } from "../../hub/change";
import type { Hub } from "../../hub/open";
import type { PhaseDeps, PhaseOutcome, PhaseWriter } from "../../plan/phase-writer";
import { readLocalPlans } from "../../plan/read-plans";
import { madeBy, sendFirst } from "../../plan/send-first";
import { approvalOf } from "../../questions/gate";
import { openQuestionOn } from "../../questions/on-phase";
import { guardedWrite } from "../../runtime/write-guard";
import { pushedBranch } from "../../sync/cloud-tips";
import { workerWorld } from "./crew-workers";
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
}

// Brings home what they pushed. Without a cloud worker nothing is asked and nothing is built.
export async function carryCloudWork(carrying: Carrying, workers: MessagePorts, report: Report): Promise<BroughtHome> {
  const { crews, deps, run, by } = carrying;
  if (!cloudWorkersFor(crews.store.read(), run, deps.now().getTime()).length) return { waits: false, tips: new Map() };
  const done = await guardedWrite(() => carryAll(cloudPorts(carrying, workers, report), { store: crews.store, by, run }));
  const waiting = done.ok ? done.value.flatMap(whatWaits) : [`Nothing of the cloud workers was brought home: ${done.reason}`];
  report.forYou.push(...waiting);
  return { waits: waiting.length > 0, tips: new Map((done.ok ? done.value : []).flatMap((each) => { const tip = lookedAt(crews.hub, each); return tip === undefined ? [] : [[each.worker.id, tip]]; })) };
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
  if (ran.kind === "waiting" && (ran.row.message || !occupies(ran.row))) return [];
  return ran.kind === "waiting" || ran.kind === "failed" ? [waitingLine(worker, ran.reason, "The same after several ticks: look at it yourself")] : [];
}

export function cloudPorts({ crews, deps, run, by }: Carrying, workers: MessagePorts, report: Report): CarryPorts {
  const { hub } = crews, { folderOf } = workerWorld(crews, deps);
  const as = (worker: Worker): PhaseDeps & CrewDeps => inItsName(deps, worker);
  const folder = ({ cwd, title }: Worker): string => {
    if (cwd === undefined || !existsSync(cwd)) throw Error(`the folder of ${title} is gone`);
    return cwd;
  };
  const planOf = (worker: Worker) => readLocalPlans(folder(worker), deps, deps.now()).joined(worker.spec);
  const writerFor = (worker: Worker): PhaseWriter => {
    const writer = phaseContext(folder(worker), as(worker)).writerFor(worker.spec);
    if (typeof writer === "string") throw Error(writer);
    return writer;
  };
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
      if (!base || !branch) return { ok: false, reason: "nobody knows where it began" };
      const listed = git.out(["ls-remote", "origin", `refs/heads/${branch}`], NETWORK), tip = listed.ok ? listed.value.split("\t")[0] : undefined;
      if (!listed.ok || !tip) return listed.ok ? { ok: true, value: { commits: [] } } : listed;
      const commits = readCloudBranch(git, { base, tip });
      return commits.ok ? { ok: true, value: { tip, commits: commits.value } } : commits;
    },
    phases: (worker) => planOf(worker)?.phases,
    async land(worker, tip) {
      const landed = landOnPhaseBranch(gitAt(folder(worker), deps.runner), tip, phaseBranch(worker));
      if (landed.kind === "done" && landed.behind) report.forYou.push(`${worker.title} · its work is on origin and not in ${worker.cwd} (${landed.behind})`);
      return landed;
    },
    tick: async (worker, { id, sha }) => refusalOf(await writerFor(worker).tick({ phase: worker.target, selector: id, commit: sha })),
    async askApproval(worker) {
      const plan = planOf(worker), phase = plan?.phases.find(({ id }) => id === worker.target);
      for (const { id, text, done, gate } of phase?.tasks ?? []) {
        if (!plan || !phase || done || !(gate || isGateItem(text))) continue;
        const given = approvalOf(plan, phase.id, id);
        if (!given && openQuestionOn(plan, phase.id)) return undefined;
        const writer = writerFor(worker), refused = refusalOf(await (given ? writer.tick({ phase: phase.id, selector: id }) : writer.park({ phase: phase.id, question: text, at: isoTimestamp(deps.now()) })));
        if (refused || !given) return refused;
      }
      return undefined;
    },
    deliver: async (worker, tip) => deliverPhase(folder(worker), worker.spec, tip, phaseBranch(worker), as(worker)),
    async note(worker, text) {
      const kept = await writerFor(worker).note({ phase: worker.target, note: text, at: isoTimestamp(deps.now()) });
      // Trying again changes nothing about that, and the worker has to end.
      if (kept.kind === "invalid") report.forYou.push(`${worker.title} · its last words are on no board (${kept.reason}): ${text}`);
      return kept.kind === "refused" ? kept.reason : undefined;
    },
    sendSaved: (worker) => sendFirst(gitAt(folder(worker), deps.runner), as(worker), madeBy(worker.session ?? "", worker.spec)),
    ask({ spec, target }, text) {
      const asked = ask(hub, by, run, { spec, phase: target, text }, deps.now().getTime());
      if (!asked.ok) return asked.reason;
      const crew = crews.store.read().runs.find(({ id }) => id === run)?.spec;
      report.forYou.push(`Needs you: ${text}\nWhen they answered: crew answer${crew ? ` --spec ${crew}` : ""} ${asked.value} "<their words>"`);
      return undefined;
    },
    report: ({ title }, line) => void report.forYou.push(`${title} · ${line}`),
    async removeBranch(worker, at): Promise<Result<void>> {
      const main = folderOf(worker), ref = `refs/heads/${worker.cloud?.branch}`;
      if (main === undefined) return { ok: false, reason: "its clone is gone" };
      // Refused: something was pushed after that, or it is gone already. Either way nobody looks again.
      const removed = leasePush(gitAt(main, deps.runner), ref, at, `:${ref}`);
      return removed.kind === "offline" ? { ok: false, reason: removed.reason } : { ok: true, value: undefined };
    },
  };
}

function refusalOf(outcome: PhaseOutcome): string | undefined {
  return outcome.kind === "refused" || outcome.kind === "invalid" ? outcome.reason : undefined;
}
