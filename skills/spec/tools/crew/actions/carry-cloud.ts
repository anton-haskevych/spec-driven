import type { Result } from "../../core/result";
import { runAction, type Action, type Answer, type Gate, type Ran } from "../../core/run-action";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { askAgain, cameBackText } from "../message-text";
import { openTasks, readReport, type CloudCommit, type CloudReport } from "../rules/cloud-report";
import { isLeavingDue, nextCloudStep, whoHears, type CloudSeen, type CloudStep } from "../rules/cloud-step";
import { withReturned, type CloudRun, type Returned } from "../rules/cloud-run";
import { occupies, type Crews, type CrewRun, type Worker } from "../rules/crews";
import { deliver, handOver, type Brought, type EndPorts } from "./deliver-cloud";
import { tell, type MessagePorts } from "./message";
import { workerRow, type CrewStore } from "./worker-row";

// Brings home what cloud workers pushed. They can reach neither the board nor the phase's branch, so their crew does it in
// their name. Every step can be repeated, because the process that does it can die at any moment.

export interface CloudBranch {
  // Absent: it is not on origin.
  tip?: string;
  commits: readonly CloudCommit[];
}

type Phases = readonly Pick<PhaseDoc, "id" | "tasks">[];

export interface CarryPorts extends MessagePorts, EndPorts {
  // One process at a time for each worker. Undefined: another one is at it.
  takeTurn(worker: Worker): { giveBack(): void } | undefined;
  readBranch(worker: Worker): Promise<Result<CloudBranch>>;
  // The phases of its spec as the board shows them now, with what is only saved here. Undefined: the spec is not on it.
  phases(worker: Worker): Phases | undefined;
  land(worker: Worker, tip: string): Promise<Brought>;
  // Answers with why it was not ticked.
  tick(worker: Worker, task: CloudReport["tasks"][number]): Promise<string | undefined>;
  // Asks a person. The same question again changes nothing.
  ask(worker: Worker, text: string): string | undefined;
  // For its overseer, about something that stops nothing.
  report(worker: Worker, line: string): void;
  removeBranch(worker: Worker, at: string): Promise<Result<void>>;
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
  return workers.filter((worker) => own && worker.cloud && !worker.cloud.swept && worker.state !== "starting" && worker.state !== "uncertain" && isMine(worker, own));
}

export async function carryAll(ports: CarryPorts, { store, by, run }: Crew): Promise<Carried[]> {
  const carried: Carried[] = [], pass = { delivered: false };
  for (const worker of cloudWorkersFor(store.read(), run, ports.now())) {
    const turn = ports.takeTurn(worker);
    if (!turn) continue;
    const one = await carryOne(ports, { store, by, worker, pass }).catch((error: unknown) => ({ ran: { kind: "failed", reason: String(error) } as const }));
    turn.giveBack();
    carried.push({ worker, ...one });
  }
  return carried;
}

// A delivery can take minutes and a tick is stopped after five, so each has one at most.
interface Pass { delivered: boolean }

async function carryOne(ports: CarryPorts, { store, by, worker, pass }: { store: CrewStore; by: string; worker: Worker; pass: Pass }): Promise<Omit<Carried, "worker">> {
  const row = workerRow(store, by, worker.id);
  // Nobody reads the branch of one that left.
  const branch: Result<CloudBranch> = occupies(worker) ? await ports.readBranch(worker) : { ok: true, value: { commits: [] } };
  if (!branch.ok) return { ran: { kind: "waiting", row: worker, reason: `its branch could not be read (${branch.reason})` } };
  const { tip } = branch.value;
  return { ran: await runAction(row, carry(ports, branch.value, pass)), ...(tip !== undefined && { tip }) };
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Its branch goes, unless something was pushed since it was brought home.
async function sweep({ removeBranch }: Pick<CarryPorts, "removeBranch">, worker: Worker, cloud: CloudRun): Promise<Answer<Worker>> {
  const at = cloud.carried ?? cloud.base, removed = at === undefined ? undefined : await removeBranch(worker, at);
  return removed && !removed.ok ? wait(removed.reason) : next({ ...worker, cloud: { ...cloud, swept: true } });
}

interface Carrying { ports: CarryPorts; pass: Pass; see(worker: Worker): CloudSeen | undefined; told: boolean }

function carry(ports: CarryPorts, branch: CloudBranch, pass: Pass): Action<Worker> {
  const carrying: Carrying = { ports, pass, told: false, see: (worker) => seenNow(worker, branch, ports.phases(worker)) };
  return (worker) => {
    const { cloud } = worker;
    if (!cloud || cloud.swept) return undefined;
    if (!occupies(worker)) return () => sweep(ports, worker, cloud);
    const seen = carrying.see(worker);
    if (!seen) return async () => wait("its spec is not on the board, so nothing of it can be ticked");
    const step = nextCloudStep(worker, seen, ports.now());
    return step && ((gate) => take(carrying, worker, { step, seen }, gate));
  };
}

// Its commits are read once, the board before every step.
function seenNow(worker: Worker, { tip, commits }: CloudBranch, phases: Phases | undefined): CloudSeen | undefined {
  if (!phases) return undefined;
  const about = { phase: worker.target, phases }, report = readReport(commits, about);
  const told = (worker.cloud?.returned ?? []).filter((each) => each.about === "notes" || each.about === "done");
  const said = new Set(told.flatMap((each) => readReport(commits.slice(0, commits.findIndex(({ sha }) => sha === each.tip) + 1), about).problems));
  return { report, open: new Set(openTasks(about)), unsaid: report.problems.filter((problem) => !said.has(problem)), ...(tip !== undefined && { tip }) };
}

async function take(carrying: Carrying, worker: Worker, { step, seen }: { step: CloudStep; seen: CloudSeen }, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const { ports, pass, see } = carrying;
  // Asked again after everything was sent: a tick that the board did not keep shows its task as open.
  const isLanded = () => { const now = see(worker); return now !== undefined && nextCloudStep(worker, now, ports.now())?.kind !== "land"; };
  switch (step.kind) {
    case "land": {
      const landed = await land(ports, worker, step.tip, seen);
      return landed.kind === "back" ? turnBack(carrying, worker, { ...landed, tip: step.tip }, gate) : landed;
    }
    case "deliver": {
      if (pass.delivered) return wait("another one was delivered in this tick, and the next tick delivers it");
      const end = await deliver(ports, worker, step.tip, isLanded);
      pass.delivered = end.kind !== "wait";
      return end.kind === "back" ? turnBack(carrying, worker, { ...end, tip: step.tip }, gate) : end;
    }
    case "hand over": return handOver(ports, worker, { ...(seen.tip !== undefined && { tip: seen.tip }), ...(seen.report.lastBody !== undefined && { words: seen.report.lastBody }) }, isLanded);
    case "turn back": return turnBack(carrying, worker, { about: step.about, tip: step.tip, text: seen.unsaid.join("\n") }, gate);
  }
}

const returnedTo = (worker: Worker, back: Returned): Worker => worker.cloud ? { ...worker, cloud: withReturned(worker.cloud, back) } : worker;

type Back = Extract<Brought, { kind: "back" }>;

// The branch first. The board takes a tick only for a commit that is on it.
async function land(ports: CarryPorts, worker: Worker, tip: string, { report, open }: CloudSeen): Promise<Answer<Worker> | Back> {
  const { cloud, target } = worker, landed = await ports.land(worker, tip);
  if (landed.kind === "waits") return wait(landed.reason);
  if (landed.kind === "back") return landed;
  const others = new Set((ports.phases(worker) ?? []).filter(({ id }) => id !== target).flatMap(({ tasks }) => tasks.filter(({ done }) => !done).map(({ id }) => id)));
  for (const task of report.tasks) {
    if (!open.has(task.id) && !others.has(task.id)) continue;
    const why = await ports.tick(worker, task);
    if (why && open.has(task.id)) return wait(`${task.id} could not be ticked (${why})`);
    if (why) ports.report(worker, `${task.id} is in another phase now and was not ticked (${why})`);
  }
  return !cloud || cloud.carried === tip ? wait("the board did not keep a tick of it, so it was made again") : next({ ...worker, cloud: { ...cloud, carried: tip } });
}

// It goes back to whoever can judge it: the worker once, a person when it comes back for the same reason.
async function turnBack(carrying: Carrying, worker: Worker, { text, ...back }: Pick<Back, "about" | "text"> & Pick<Returned, "tip">, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const { ports, told } = carrying, returned = { about: back.about, tip: back.tip };
  switch (whoHears(worker.cloud!, returned)) {
    case "nobody": return next(returnedTo(worker, returned));
    case "person": {
      const unasked = ports.ask(worker, askAgain(worker, text));
      return unasked ? wait(unasked) : next(returnedTo(worker, returned));
    }
    case "worker": {
      if (told) return wait("it was told something a moment ago, and hears the rest with the next tick");
      const step = tell(ports, { text: cameBackText(text, back.tip), resume: false }, (row, { input }) => returnedTo(row, { ...returned, message: input }))(worker);
      // An earlier message is settled first.
      carrying.told = worker.message === undefined;
      return step ? step(gate) : wait("nothing can be sent to it");
    }
  }
}
