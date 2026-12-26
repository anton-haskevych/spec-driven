import { runAction } from "../../core/run-action";
import { tellInstructions } from "../../crew/actions/tell-instructions";
import { workerRow } from "../../crew/actions/worker-row";
import type { CrewDeps } from "../../crew/deps";
import { traitsOf } from "../../crew/host-traits";
import { changedInstructions } from "../../crew/message-text";
import { workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { occupies, type CrewRun, type Worker } from "../../crew/rules/crews";
import { confirmedBy } from "./confirmed-by";
import type { CrewWorkers } from "./crew-workers";

// Tells the workers of a crew what a person changed for them. `crew note` does it at once, and every tick does what is left.

export type Told = { worker: Worker; changedAt: number } & (
  | { kind: "told" | "at its start" }
  // Only the overseer's own message reaches it, and this is the text.
  | { kind: "by hand"; text: string }
  | { kind: "not told"; reason: string });

export interface Telling {
  crews: ProjectCrews;
  deps: CrewDeps;
  by: string;
  run: CrewRun;
  workers: CrewWorkers;
}

// One that is on its way counts. When it never arrives, the next tick sends it again.
const withItsMessage = (worker: Worker): Worker => worker.message?.instructions ? { ...worker, knownInstructions: worker.message.instructions } : worker;

// Those that go by something else than what counts now.
export const notUpToDate = ({ crews, run, workers }: Pick<Telling, "crews" | "run" | "workers">): Worker[] => workersOfRun(crews.store.read(), run).filter((worker) => {
  const now = occupies(worker) ? workers.instructionsFor(withItsMessage(worker)) : undefined;
  return now && (!now.ok || now.value.change);
});

export async function tellWorkers(telling: Telling): Promise<Told[]> {
  const told: Told[] = [];
  for (const worker of notUpToDate(telling)) told.push(await tellOne(telling, worker));
  return told;
}

async function tellOne({ crews, deps, by, run: { runner: person }, workers }: Telling, worker: Worker): Promise<Told> {
  const now = workers.instructionsFor(worker), about = { worker, changedAt: now.ok ? now.value.changedAt : 0 };
  if (worker.state === "starting") return { ...about, kind: "at its start" };
  if (!now.ok) return { ...about, kind: "not told", reason: now.reason };
  if (worker.state === "uncertain") return { ...about, kind: "not told", reason: "nobody knows yet whether it runs" };
  const { change, lines } = now.value;
  if (!change) return { ...about, kind: "told" };
  if (!traitsOf(worker).hearsAtWork) return { ...about, kind: "by hand", text: changedInstructions(worker, { change, lines }, person) };
  const row = workerRow(crews.store, by, worker.id);
  const send = async () => runAction(row, tellInstructions({ ...workers, person, confirmedBy: (each) => confirmedBy(each, crews, deps) }));
  const ran = await send().catch((error: unknown) => ({ kind: "failed", reason: String(error) } as const));
  const after = row.read(), left = after && workers.instructionsFor(withItsMessage(after));
  if (left?.ok && !left.value.change) return { ...about, kind: "told" };
  return { ...about, kind: "not told", reason: "reason" in ran ? ran.reason : "the message did not arrive" };
}

export const sendByHand = ({ worker: { title }, text }: Pick<Extract<Told, { kind: "by hand" }>, "worker" | "text">): string => `→ SendMessage "${title}": "${text}"`;

const stillOlder = ({ title }: Worker, reason: string) => `${title} still follows the older instructions: ${reason.replace(/\.$/, "")}. The next tick tries again.`;

// The last line is the one an overseer goes by, so it names everybody.
export function noteAnswer(noted: string, told: readonly Told[]): string[] {
  const names = (kind: Told["kind"]) => told.filter((each) => each.kind === kind).map(({ worker }) => worker.title).join(", ");
  const part = (kind: Told["kind"], what: string) => names(kind) ? [`${what}: ${names(kind)}`] : [];
  return [
    ...told.flatMap((each) => each.kind === "by hand" ? [sendByHand(each)] : each.kind === "not told" ? [stillOlder(each.worker, each.reason)] : []),
    [noted, ...part("told", "Told"), ...part("by hand", "Send it yourself, line above"), ...part("at its start", "Reads it at the start"), ...part("not told", "Not told yet")].join(" · "),
  ];
}

// A worker that was written to has that long to read it before anybody asks again.
const READS_WITHIN_MS = 5 * 60_000;

export interface ToldInTick { done: string[]; forYou: string[]; waits: boolean }

export function tickAnswer(told: readonly Told[], now: number): ToldInTick {
  const answer: ToldInTick = { done: [], forYou: [], waits: false };
  for (const each of told) {
    const { worker, changedAt } = each;
    if (each.kind === "told") answer.done.push(`Told ${worker.title} what changed in its instructions`);
    if (each.kind === "by hand" && now - changedAt >= READS_WITHIN_MS) answer.forYou.push(`${worker.title} has not read what changed in its instructions. ${sendByHand(each)}`);
    if (each.kind === "by hand" && now - changedAt < READS_WITHIN_MS) answer.waits = true;
    if (each.kind === "not told") {
      answer.done.push(stillOlder(worker, each.reason));
      // One in the cloud answers with a push, and the wait watches for that.
      answer.waits ||= !worker.cloud || (!worker.message && !worker.cloud.leaves);
    }
  }
  return answer;
}
