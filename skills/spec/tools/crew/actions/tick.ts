import type { Result } from "../../core/result";
import { runAction, type Ran } from "../../core/run-action";
import { interruptedLaunch } from "../rules/cloud-destination";
import { fullCrew, occupies, sameWork, type Crews, type Worker } from "../rules/crews";
import { admit, type Admission, type Start } from "../rules/slots";
import { launch, type LaunchPorts } from "./launch";
import { lookAfter, type LookAfterPorts } from "./look-after";
import { workerRow, type CrewStore } from "./worker-row";

// What one crew does each time it looks: finds out what became of every worker, gives back what ended sessions hold, and
// starts what can start. Two of these at once do no harm, because every step is saved against what it was decided from.

export type { LaunchPorts } from "./launch";
export type Choice = Omit<Start, "id" | "run" | "previous" | "sender" | "retryOf">;

export interface TickPorts {
  // The overseer this tick speaks for. One that was replaced meanwhile starts nothing more.
  by: string;
  store: CrewStore;
  workers: LookAfterPorts & LaunchPorts;
  // Brings home what this crew's cloud workers pushed.
  carry(onClosed: () => Promise<void>): Promise<void>;
  // Gives back what the sessions that ended still hold.
  settle(looked: readonly Looked[]): Promise<void>;
  // Reads the board now and says what this crew would start, best first, given the crews as they were a moment ago.
  choose(crews: Crews): Promise<Iterable<Choice>>;
  newId(): string;
  // How many starts may be under way at a time. Making a folder can take a minute.
  atOnce: number;
}

export interface Looked { worker: Worker; ran: Ran<Worker> | { kind: "failed"; reason: string } }
export interface Tried { choice: Choice; ran: Ran<Worker> | { kind: "waits" | "not taken"; reason: string } }

export async function tick(ports: TickPorts, run: string): Promise<{ looked: Looked[]; tried: Tried[] }> {
  let tried: Tried[] = [];
  const schedule = async (looked: Looked[]) => {
    await ports.settle(looked);
    const seen = ports.store.read();
    const choices = await ports.choose(seen);
    const fresh = Iterator.from(choices).filter(choice => !tried.some(previous => sameWork(previous.choice, choice) && previous.ran.kind !== "waits" && previous.ran.kind !== "not taken"));
    tried.push(...await startChoices(ports, run, seen, fresh));
  };
  // While other deliveries go on, a cloud worker is theirs. One here can be gone and still keep others out of its folder.
  await ports.carry(async () => schedule(await lookAfterAll(ports, ({ cloud }) => !cloud)));
  const looked = await lookAfterAll(ports);
  // Until that look, somebody who left can still seem to be in a folder. What was turned down before it gets another try.
  const early = tried.filter(wasTurnedDownHere);
  tried = tried.filter((each) => !early.includes(each));
  await schedule(looked);
  tried.unshift(...early.filter(({ choice }) => !tried.some((again) => sameWork(again.choice, choice))));
  return { looked, tried };
}

const wasTurnedDownHere = ({ choice, ran }: Tried) => !choice.cloud && "row" in ran && ran.row?.state === "withdrawn" && ran.row.sentAt === undefined;

// Somebody may have resumed one that left, or its start arrives late.
const LEFT_LATELY_MS = 60 * 60_000;

interface LookingAfter { store: CrewStore; by: string; workers: LookAfterPorts }

// Every worker of this computer, also those of other crews and of nobody. A crew without an overseer would keep its slots
// otherwise. One that can't be looked at stops none of the others.
export async function lookAfterAll(ports: LookingAfter, whom: (worker: Worker) => boolean = () => true): Promise<Looked[]> {
  const now = ports.workers.now();
  const looked: Looked[] = [];
  for (const worker of ports.store.read().workers.filter(whom))
    if (occupies(worker) || worker.astray || now - (worker.leftAt ?? 0) < LEFT_LATELY_MS) looked.push(await lookAfterOne(ports, worker));
  return looked;
}

export async function lookAfterOne({ store, by, workers }: LookingAfter, worker: Worker): Promise<Looked> {
  const ran = await runAction(workerRow(store, by, worker.id), lookAfter(workers)).catch((error: unknown) => ({ kind: "failed", reason: String(error) } as const));
  return { worker, ran };
}

async function startChoices(ports: TickPorts, id: string, seen: Crews, choices: Iterable<Choice>): Promise<Tried[]> {
  const { store, workers, newId, atOnce } = ports;
  const tried: Tried[] = [];
  const next = choices[Symbol.iterator]();
  async function startOneAfterAnother(): Promise<void> {
    for (let choice = next.next(); !choice.done; choice = next.next()) {
      const { value } = choice;
      const now = store.read();
      const run = now.runs.find((each) => each.id === id);
      if (!run || (!value.cloud && fullCrew(now, run, { kind: value.kind }))) return;
      const prior = seen.workers.findLast(row => sameWork(row, value));
      const retry = prior && interruptedLaunch(prior) ? prior : undefined;
      if (retry) {
        const checked = workers.reconcile?.(retry);
        if (!checked?.ok) {
          tried.push({ choice: value, ran: { kind: "not taken", reason: checked?.reason ?? "cannot verify the interrupted launch" } });
          continue;
        }
      }
      const taken = admitAndLaunch(ports, () => ({ ...value, id: newId(), run: id, sender: workers.me, previous: prior?.id, retryOf: retry?.id }));
      if (taken.kind !== "admitted") {
        tried.push({ choice: value, ran: { kind: taken.kind === "waits" ? "waits" : "not taken", reason: taken.reason } });
        if (taken.kind === "waits") return;
        continue;
      }
      tried.push({ choice: value, ran: await taken.result });
    }
  }
  await Promise.all(Array.from({ length: atOnce }, startOneAfterAnother));
  return tried;
}

interface Launching { store: CrewStore; by: string; workers: LaunchPorts }

export function admitAndLaunch({ store, by, workers }: Launching, start: () => Start) {
  const taken = take(store, crews => admit(crews, by, start(), workers.now()));
  if (taken.kind !== "admitted") return taken;
  const result = runAction(workerRow(store, by, taken.worker.id), launch(workers));
  return { kind: "admitted" as const, result };
}

// Asks a rule for a place and saves its answer. A crew that has to wait keeps its place in line.
export function take(store: CrewStore, ask: (crews: Crews) => Admission): Admission {
  let admission: Admission = { kind: "refused", reason: "" };
  const saved: Result<Crews> = store.change((crews) => {
    admission = ask(crews);
    return admission.kind === "refused" ? { ok: false, reason: admission.reason } : { ok: true, value: admission.crews };
  });
  return saved.ok ? admission : { kind: "refused", reason: saved.reason };
}
