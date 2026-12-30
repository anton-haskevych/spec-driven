import { isoTimestamp } from "../../core/schedule";
import type { Answer, Gate, Step } from "../../core/run-action";
import type { Result } from "../../core/result";
import { answerText, askAgain, BEGIN_NOW, cameBackText, STILL_THERE } from "../message-text";
import { hasArrived } from "../rules/cloud-arrivals";
import { questionIn } from "../rules/cloud-question";
import { withQuestion, withReturned, type CloudRun, type OpenQuestion, type Returned } from "../rules/cloud-run";
import { whoHears } from "../rules/cloud-step";
import type { Worker } from "../rules/crews";
import type { EndPorts } from "./deliver-cloud";
import { settleMessage, tell, type MessagePorts, type Telling } from "./message";

// What a cloud worker is told and what is asked for it. One message is on its way at a time.

export interface AskedOnBoard { question: string; recommend?: string; at: string }

// What became of its question. "gone": the board did not keep it. `by`: the person who said it.
export type QuestionNow = { kind: "open" } | { kind: "gone" } | { kind: "answered"; question: string; words: string; by?: string };

export interface TalkPorts extends MessagePorts, Pick<EndPorts, "passGates"> {
  questionNow(worker: Worker, question: OpenQuestion): QuestionNow;
  // Whether the board takes a question about its phase. It takes none when every task is ticked.
  isOnBoard(worker: Worker): boolean;
  // Puts its question on the board, in place of one of its own that is still open. Answers with why not.
  askOnBoard(worker: Worker, asked: AskedOnBoard): Promise<string | undefined>;
  // Asks through the crew, for what the board doesn't take. The same open question again keeps its number.
  ask(worker: Worker, text: string): Result<number>;
  // For its overseer, about something that stops nothing.
  report(worker: Worker, line: string): void;
}

export interface Talking {
  ports: TalkPorts;
  worker: Worker;
  gate: Gate<Worker>;
  // The newest message it confirmed.
  confirmed: number;
  boundary?: string;
  // It was written to before and said nothing. When it says nothing this time either, it is closed.
  isLastChance: boolean;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);
const withCloud = (worker: Worker, change: Partial<CloudRun>): Worker => ({ ...worker, cloud: { ...worker.cloud!, ...change } });

export const latestAnswer = (now: QuestionNow | undefined): string | undefined => now?.kind === "answered" ? answerText(now) : undefined;

export async function askFor({ ports, worker, gate }: Talking, { sha, question: words }: { sha: string; question: string }): Promise<Answer<Worker>> {
  const unpassed = await ports.passGates(worker);
  if (unpassed) return wait(unpassed);
  if (!ports.isOnBoard(worker)) return askPerson(ports, worker, sha, `The cloud worker on ${worker.title} asks: ${words}`);
  // Saved first: whoever dies after the board has it finds it by its time.
  const at = isoTimestamp(new Date(ports.now())), row = { ...worker, cloud: withQuestion(worker.cloud!, { sha, on: { board: at } }) };
  const refused = gate(row, () => {});
  if (refused !== undefined) return wait(refused);
  const unasked = await ports.askOnBoard(row, { ...questionIn(words), at });
  return unasked ? wait(`its question is not on the board (${unasked})`) : next(row);
}

function askPerson(ports: TalkPorts, worker: Worker, sha: string, text: string, also = (row: Worker) => row): Answer<Worker> {
  const asked = ports.ask(worker, text);
  return asked.ok ? next(also({ ...worker, cloud: withQuestion(worker.cloud!, { sha, on: { crew: asked.value } }) })) : wait(asked.reason);
}

const send = async ({ ports, worker, gate, confirmed, boundary }: Talking, text: string, telling: Telling & { resume?: true }): Promise<Answer<Worker>> => {
  const step: Step<Worker> | undefined = tell(ports, { text, resume: telling.resume === true }, { ...telling, confirmed, boundary })(worker);
  return step ? step(gate) : wait("nothing can be sent to it");
};

export function withoutChance({ secondChanceAt: _, ...cloud }: CloudRun): CloudRun {
  return cloud;
}

const asLastChance = (row: Worker, at: number): Worker => withCloud(row, { secondChanceAt: at });

export async function passOnAnswer(talking: Talking, text: string): Promise<Answer<Worker>> {
  const { ports, worker, isLastChance } = talking, { question } = worker.cloud!, number = question?.answerNumber;
  if (!question) return wait("nobody knows what was answered");
  const { pending: _, ...asked } = question;
  const answered = (row: Worker, answerNumber: number | undefined, pending = false) => withCloud(row, { question: { ...asked, ...(answerNumber !== undefined && { answerNumber }), ...(pending && { pending: true }) } });
  return send(talking, text, { resume: true, ...(number !== undefined && { number }), tried: (row, n) => answered(row, n, true),
    also: (row) => {
      const now = answered(row, row.message?.number);
      // Until now it waited for us, so its silence begins with the answer.
      return number === undefined || question.pending ? { ...now, cloud: withoutChance(now.cloud!) } : isLastChance ? asLastChance(now, ports.now()) : now;
    } });
}

export async function nudge(talking: Talking): Promise<Answer<Worker>> {
  const { ports, worker, confirmed } = talking, isLast = (row: Worker) => asLastChance(row, ports.now());
  const lost = !worker.message && confirmed < (worker.cloud?.lastNumber ?? 0) ? ` It never confirmed message ${worker.cloud!.lastNumber}. Say that again if it still matters.` : "";
  const said = await send(talking, hasArrived(worker) ? STILL_THERE : BEGIN_NOW, { also: isLast, tried: isLast });
  if (!worker.message) ports.report(worker, hasArrived(worker) ? `nothing was pushed for 45 minutes, so it was asked whether it is still there.${lost}` : "nothing was pushed since it was started, so it was told to begin. Without a push in 15 minutes its launch is closed.");
  return said;
}

const isAnswerOnItsWay = ({ message, cloud }: Worker) => message?.number !== undefined && message.number === cloud?.question?.answerNumber;

export interface CameBack extends Pick<Returned, "about" | "tip"> { text: string }

// It goes back to whoever can judge it: the worker once, a person when it comes back for the same reason.
export async function turnBack(talking: Talking, { text, ...returned }: CameBack): Promise<Answer<Worker>> {
  const { ports, worker, gate, isLastChance } = talking, back = (row: Worker, message?: string) => withCloud(row, withReturned(row.cloud!, { ...returned, ...(message !== undefined && { message }) }));
  switch (whoHears(worker.cloud!, returned)) {
    case "nobody": return next(back(worker));
    // Another question takes the place of the one before, so its answer has to be out of the way first.
    case "person": return (isAnswerOnItsWay(worker) && settleMessage(ports)(worker)?.(gate)) || askPerson(ports, worker, returned.tip, askAgain(worker, text), back);
    case "worker": return send(talking, cameBackText(text, returned.tip), { also: (row, { input }) => { const now = back(row, input); return isLastChance ? asLastChance(now, ports.now()) : now; } });
  }
}
