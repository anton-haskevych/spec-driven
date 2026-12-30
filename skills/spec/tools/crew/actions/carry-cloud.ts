import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { runAction, type Action, type Answer, type Gate, type Ran } from "../../core/run-action";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { openTasks, readReport, reportFor, type CloudCommit, type CloudReport } from "../rules/cloud-report";
import { changedKind, isClosedWith, type KindOf } from "../rules/cloud-evidence";
import { isLeavingDue, nextCloudStep, type CloudSeen, type CloudStep } from "../rules/cloud-step";
import type { CloudRun, Leaving } from "../rules/cloud-run";
import { hadSecondChance, isUnheard, silenceOf, type PushedBranch } from "../rules/cloud-times";
import { MACHINE_WORKERS } from "../machine";
import { independentWorker } from "../rules/delivery-order";
import { claimedBy, occupies, type Crews, type CrewRun, type Worker } from "../rules/crews";
export type { Brought } from "./deliver-cloud";
export type { QuestionNow } from "./talk-to-cloud";
import { deliver, handOver, type Brought, type DeliveryPorts } from "./deliver-cloud";
import { askFor, latestAnswer, nudge, passOnAnswer, turnBack, withoutChance, type CameBack, type TalkPorts, type Talking } from "./talk-to-cloud";
import { requestStop } from "./leave-cloud";
import { workerRow, type CrewStore } from "./worker-row";

// Brings home what cloud workers pushed. They can reach neither the board nor the phase's branch, so their crew does it in
// their name. Every step can be repeated, because the process that does it can die at any moment.

export interface CloudBranch {
  // Absent: it is not on origin.
  tip?: string;
  commits: readonly CloudCommit[];
}

type Phases = readonly (Pick<PhaseDoc, "id" | "tasks"> & KindOf)[];

export interface CarryPorts extends TalkPorts, DeliveryPorts {
  // One process at a time for each worker. Undefined: another one is at it.
  isolatedTurn?(worker: Worker, tip?: string): Promise<Carried | undefined>;
  takeTurn(worker: Worker): { prepare?(): void; giveBack(): void } | undefined;
  // The dispatcher prepares objects in the clone. Only the worker process reads their local history.
  readBranches(workers: readonly Worker[], mode?: "prepare" | "local"): Promise<ReadonlyMap<string, Result<CloudBranch>>>;
  // The same branch as the last round of this computer saw it. Only that can say how long nothing came.
  lastRound(worker: Worker): PushedBranch | undefined;
  // The week's limit is known to be used up, so nobody there can answer.
  isResting(worker: Worker): boolean;
  // The phases of its spec as the board shows them now, with what is only saved here. Undefined: the spec is not on it.
  phases(worker: Worker): Phases | undefined;
  publishedPhases(worker: Worker): Phases | undefined;
  land(worker: Worker, tip: string): Promise<Brought>;
  // Answers with why it was not ticked.
  tick(worker: Worker, task: CloudReport["tasks"][number]): Promise<string | undefined>;
}

export interface Carried {
  worker: Worker;
  ran: Ran<Worker> | { kind: "failed"; reason: string };
  // The commit this look went by.
  tip?: string;
}

interface Crew { store: CrewStore; by: string; run: string }

// The cloud workers a crew's tick looks after. Those of a crew without an overseer wait for the next one, except that they
// end when they are to.
export function cloudWorkersFor({ runs, workers }: Crews, id: string, now: number): Worker[] {
  const own = runs.find((run) => run.id === id), without = new Set(runs.filter(({ overseer }) => overseer === undefined).map((run) => run.id));
  const isMine = (worker: Worker, { project }: CrewRun) => worker.run === id
    || (worker.project === project && (!occupies(worker) || (isLeavingDue(worker, now) && without.has(worker.run ?? ""))));
  return workers.filter((worker) => own && worker.cloud && !worker.cloud.swept && worker.state !== "starting" && (worker.state !== "uncertain" || isLeavingDue(worker, now)) && isMine(worker, own));
}

export async function carryAll(ports: CarryPorts, crew: Crew, onClosed?: () => Promise<void>): Promise<Carried[]> {
  const waiting = cloudWorkersFor(crew.store.read(), crew.run, ports.now());
  const branches = await ports.readBranches(waiting.filter(occupies), ports.isolatedTurn ? "prepare" : undefined);
  const active = new Map<Worker, Promise<Carried | undefined>>(), carried: Carried[] = [];
  function dispatch() {
    while (active.size < MACHINE_WORKERS) {
      const index = independentWorker(waiting, [...active.keys()]);
      if (index < 0) break;
      const worker = waiting.splice(index, 1)[0]!;
      const branch = branches.get(worker.id);
      const job = ports.isolatedTurn && (!occupies(worker) || branch?.ok)
        ? ports.isolatedTurn(worker, branch?.ok ? branch.value.tip : undefined)
        : carryObserved(ports, crew, worker, branch);
      active.set(worker, job.catch((error: unknown) => ({ worker, ran: { kind: "failed", reason: String(error) } })));
    }
  }
  dispatch();
  while (active.size) {
    const { worker, result } = await Promise.race([...active].map(async ([worker, job]) => ({ worker, result: await job })));
    active.delete(worker);
    dispatch();
    if (!result) continue;
    carried.push(result);
    if (active.size && occupies(worker) && "row" in result.ran && result.ran.row && !occupies(result.ran.row)) await onClosed?.();
  }
  return carried;
}

export async function carryObserved(ports: CarryPorts, { store, by, run }: Crew, worker: Worker, observed?: Result<CloudBranch>): Promise<Carried | undefined> {
  const turn = ports.takeTurn(worker);
  if (!turn) return;
  try {
    const initial = store.read().runs.find(row => row.id === run), owner = initial?.overseer;
    const owns = (expected: Worker) => {
      const rows = store.read();
      const current = rows.runs.find(row => row.id === run);
      return current?.overseer === owner && current?.state === initial?.state
        && isDeepStrictEqual(rows.workers.find(row => row.id === expected.id), expected)
        && (!occupies(expected) || !claimedBy(rows, expected));
    };
    if ((owner && owner !== by) || !owns(worker)) return;
    const branch = occupies(worker) ? observed : { ok: true as const, value: { commits: [], tip: undefined } };
    if (!branch?.ok) return { worker, ran: { kind: "waiting", row: worker, reason: `its branch could not be read (${branch?.reason ?? "no observation"})` } };
    turn.prepare?.();
    const { tip } = branch.value;
    const ran = await runAction(workerRow(store, by, worker.id), carry(ports, branch.value, owns));
    return { worker, ran, ...(tip !== undefined && { tip }) };
  } finally { turn.giveBack(); }
}

// A pull request in review or a folder in use can keep its last commits out for days. Whoever told it to leave doesn't wait for that.
const LANDS_WITHIN_MS = 5 * 60_000;

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Its branch goes, unless something was pushed since it was brought home.
async function sweep({ removeBranch }: Pick<CarryPorts, "removeBranch">, worker: Worker, cloud: CloudRun): Promise<Answer<Worker>> {
  if (cloud.stayed) return next({ ...worker, cloud: { ...cloud, swept: true } });
  const at = cloud.carried ?? cloud.base, removed = at === undefined ? undefined : await removeBranch(worker, at);
  return removed && !removed.ok ? wait(removed.reason) : next({ ...worker, cloud: { ...cloud, swept: true } });
}

interface Carrying { owns(worker: Worker): boolean; ports: CarryPorts; see(worker: Worker, read?: CarryPorts["phases"]): Seen | undefined }

interface Seen extends CloudSeen { confirmed: number; isLastChance: boolean }

function carry(ports: CarryPorts, branch: CloudBranch, owns: Carrying["owns"]): Action<Worker> {
  const carrying: Carrying = { ports, owns, see: (worker, read) => seenNow(ports, worker, branch, read) };
  return (worker) => {
    const { cloud } = worker;
    if (!cloud || cloud.swept) return undefined;
    if (!owns(worker)) return async () => wait("the cloud assignment changed");
    if (!occupies(worker)) return () => sweep(ports, worker, cloud);
    const seen = carrying.see(worker);
    if (!seen) return async () => wait("its spec is not on the board, so nothing of it can be ticked");
    const step = nextCloudStep(worker, seen, ports.now());
    return step && ((gate) => take(carrying, worker, { step, seen }, gate));
  };
}

// Its commits are read once, the board before every step.
function seenNow(ports: CarryPorts, worker: Worker, { tip, commits }: CloudBranch, read = ports.phases): Seen | undefined {
  const phases = read(worker), { returned = [], question } = worker.cloud ?? {};
  if (!phases?.some(phase => phase.id === worker.target)) return undefined;
  const about = reportFor(worker, phases), report = readReport(commits, about);
  const told = returned.filter((each) => each.about === "notes" || each.about === "done");
  const said = new Set(told.flatMap((each) => readReport(commits.slice(0, commits.findIndex(({ sha }) => sha === each.tip) + 1), about).problems));
  const now = question && ports.questionNow(worker, question), answer = latestAnswer(now);
  return { report, open: new Set(openTasks(about)), unsaid: report.problems.filter((problem) => !said.has(problem)), isUnasked: now?.kind === "gone",
    confirmed: report.acknowledged, ...silenceNow(ports, worker, report, tip), ...(tip !== undefined && { tip }), ...(answer !== undefined && { answer }) };
}

function silenceNow(ports: CarryPorts, worker: Worker, report: CloudReport, tip: string | undefined): Pick<Seen, "silence" | "hadSecondChance" | "isLastChance"> {
  const round = ports.lastRound(worker);
  // It pushed since that round.
  if (!round || (tip !== undefined && tip !== round.tip)) return { isLastChance: false };
  const had = hadSecondChance(worker, round);
  if (ports.isResting(worker)) return { hadSecondChance: true, isLastChance: false, ...(had && { silence: "rest" as const }) };
  const silence = silenceOf(worker, round, report);
  return { hadSecondChance: had, isLastChance: isUnheard(worker, round, report), ...(silence && { silence }) };
}

async function take(carrying: Carrying, worker: Worker, { step, seen }: { step: CloudStep; seen: Seen }, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const { ports, see } = carrying;
  // Asked again after everything was sent: a tick that the board did not keep shows its task as open.
  const isLanded = () => {
    const now = see(worker, ports.publishedPhases);
    if (!now) return false;
    const confirmed = nextCloudStep(worker, now, ports.now());
    return step.kind === "deliver" ? confirmed?.kind === "deliver" && confirmed.tip === step.tip : confirmed?.kind !== "land";
  };
  const talking: Talking = { ports, worker, gate, boundary: seen.tip, confirmed: seen.confirmed, isLastChance: seen.isLastChance };
  const words = lastWords(seen);
  const leave = (why: Leaving["why"], landed = isLanded) => handOver(ports, worker, { why, answerConfirmed: seen.report.answerConfirmed, ...(seen.tip !== undefined && { tip: seen.tip }), ...(words && { words }) }, landed);
  const { leaves } = worker.cloud ?? {}, isOverdue = leaves !== undefined && leaves.by + LANDS_WITHIN_MS <= ports.now();
  const orBack = (answer: Answer<Worker> | Back, tip: string) => !carrying.owns(worker) ? wait("the cloud assignment changed")
    : answer.kind === "back" ? turnBack(talking, { about: answer.about, text: answer.text, tip })
    // What doesn't get home stays on its own branch, and its note says so.
    : answer.kind === "wait" && isOverdue ? leave(leaves!.why, () => true) : answer;
  // Before anything of it moves. What is delivered already only has to end.
  const isMoving = step.kind === "land" || (step.kind === "deliver" && worker.cloud?.delivered !== step.tip);
  const changed = isMoving ? changedKind(worker, ports.phases(worker)) : undefined;
  if (changed && isMoving) return orBack(wait(changed), step.tip);
  switch (step.kind) {
    case "land": return orBack(await land(carrying, worker, step.tip, seen), step.tip);
    case "deliver": return orBack(await deliver(ports, worker, step.tip, isLanded, () => carrying.owns(worker)), step.tip);
    case "hand over": return leave(step.why);
    case "ask": return askFor(talking, step);
    case "answer": return passOnAnswer(talking, step.text);
    case "turn back": return turnBack({ ...talking, isLastChance: seen.isLastChance || seen.silence === "nudge" }, { about: step.about, tip: step.tip, text: seen.unsaid.join("\n") } satisfies CameBack);
    case "retry stop": {
      const stop = requestStop(ports, seen.confirmed, seen.tip ?? "", step.number)(worker);
      return stop ? stop(gate) : wait("stop pending");
    }
    case "nudge": return nudge(talking);
    // While it can't answer, what it was told counts for nothing.
    case "rest": return next({ ...worker, cloud: withoutChance(worker.cloud!) });
  }
}

type Back = Extract<Brought, { kind: "back" }>;

// What it saw and nobody ticked would else stay in a commit that the next one never reads.
function lastWords({ report, open }: CloudSeen): string {
  const { lastBody, noted, tasks } = report;
  return [noted ?? lastBody, ...tasks.flatMap(({ id, saw }) => saw !== undefined && open.has(id) && saw !== lastBody ? [`${id}: ${saw}`] : [])].filter(Boolean).join("\n\n");
}

// The branch first. The board takes a tick only for a commit that is on it.
async function land({ ports, owns }: Carrying, worker: Worker, tip: string, { report, open }: CloudSeen): Promise<Answer<Worker> | Back> {
  const { cloud, target } = worker, landed = await ports.land(worker, tip);
  if (landed.kind === "waits") return wait(landed.reason);
  if (landed.kind === "back") return landed;
  const others = new Set((ports.phases(worker) ?? []).filter(({ id }) => id !== target).flatMap(({ tasks }) => tasks.filter(({ done }) => !done).map(({ id }) => id)));
  for (const task of report.tasks) {
    if (!open.has(task.id) && !others.has(task.id)) continue;
    if (!owns(worker)) return wait("the cloud assignment changed");
    const changed = changedKind(worker, ports.phases(worker));
    if (changed) return wait(changed);
    const why = await ports.tick(worker, task);
    if (why && open.has(task.id)) return wait(`${task.id} could not be ticked (${why})`);
    if (why) ports.report(worker, `${task.id} is in another phase now and was not ticked (${why})`);
  }
  if (!cloud || cloud.carried === tip) return wait("the board did not keep a tick of it, so it was made again");
  tellWhatCameLate(ports, worker, report);
  const carried = { ...cloud, carried: tip };
  if (cloud.waitingFor && report.state.kind === "parked" && report.state.sha === tip) {
    delete carried.waitingFor;
    carried.resolvedAt = ports.now();
  }
  return next({ ...worker, cloud: carried });
}

// Its task was closed before, and the board keeps that. Said right before the row notes that this commit is home.
function tellWhatCameLate(ports: CarryPorts, worker: Worker, { tasks }: CloudReport): void {
  const own = ports.phases(worker)?.find(({ id }) => id === worker.target)?.tasks ?? [];
  for (const { id, sha, saw, isNew } of tasks) {
    const closed = own.find((task) => task.id === id && task.done);
    if (saw !== undefined && isNew && closed && !isClosedWith(closed, sha)) ports.report(worker, `${id} was closed before, and the board keeps that. What the worker said since (${sha.slice(0, 7)}): ${saw.replace(/\s+/g, " ")}`);
  }
}
