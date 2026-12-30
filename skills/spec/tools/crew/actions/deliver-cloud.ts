import type { Result } from "../../core/result";
import type { Answer } from "../../core/run-action";
import { isoTimestamp } from "../../core/schedule";
import type { BasedOn } from "../../plan/ops/note-baseline";
import type { LastWords, Leaving, ReturnReason } from "../rules/cloud-run";
import type { Worker } from "../rules/crews";
import { ended } from "../rules/worker-life";
import type { MessagePorts } from "./message";

// The end of a cloud worker. Its work is where others go on with it before its claim goes back.

export type Brought =
  | { kind: "done" }
  // Nothing the worker could change. The next tick tries again.
  | { kind: "waits"; reason: string }
  | { kind: "back"; about: ReturnReason; text: string };

export interface EndPorts extends Pick<MessagePorts, "measure" | "now"> {
  // Ticks the gates it is past, which no commit can. Answers with what is in the way.
  passGates(worker: Worker): Promise<string | undefined>;
  // Asks for an approval that is still open, so that nobody starts the phase only for that. Answers with what is in the way.
  askApproval(worker: Worker): Promise<string | undefined>;
  // Checks the spec and brings the phase's branch to where finished work goes. A second time changes nothing.
  deliver(worker: Worker, tip: string, owns: () => boolean): Promise<Brought>;
  // Closes a question that waits for a person and is on no board. Answers with what a person said to it and it did not confirm.
  leaveQuestion(worker: Worker, answerConfirmed?: boolean): string | undefined;
  // The one note of its phase, as it is now.
  noteNow(worker: Worker): { text?: string; basedOn?: BasedOn };
  // Replaces the note that they were written after. Answers with why that has to be tried again.
  note(worker: Worker, words: LastWords & { text: string }): Promise<string | undefined>;
  // Says it when the board had no place for them any more.
  tellDisplaced(worker: Worker): void;
  // Waits until what was saved in its name is on the board. Answers with why some of it stays.
  sendSaved(worker: Worker): Promise<string | undefined>;
}

const stayed = (branch: string, tip: string) => `Its last commits did not fit on the phase's branch. They are on origin/${branch}, up to ${tip.slice(0, 7)}.`;
// Older installations keep the previous worker's undelivered branch only in this note.
function previousBranches(note = "", branch: string) {
  return note.split("\n").filter(line => {
    const [, previous, tip] = /origin\/(\S+), up to ([^.\s]+)\.$/.exec(line) ?? [];
    return previous && tip && previous !== branch && line === stayed(previous, tip);
  });
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);

// Whether everything it finished is ticked, asked of the board as it is after the sending.
type IsLanded = () => boolean;

export interface DeliveryPorts extends EndPorts {
  removeBranch(worker: Worker, at: string): Promise<Result<void>>;
}

export async function deliver(ports: DeliveryPorts, worker: Worker, tip: string, isLanded: IsLanded, owns: () => boolean): Promise<Answer<Worker> | Extract<Brought, { kind: "back" }>> {
  if (worker.cloud?.delivered === tip) {
    const finished = await end(ports, worker, "finished", isLanded);
    if (finished.kind !== "next" || !finished.row) return finished;
    if (!owns()) return wait("the cloud assignment changed");
    const removed = await ports.removeBranch(worker, tip);
    if (!removed.ok) return wait(removed.reason);
    if (!owns()) return wait("the cloud assignment changed");
    ports.leaveQuestion(worker);
    return { kind: "next", row: { ...finished.row, cloud: { ...worker.cloud, swept: true } } };
  }
  for (const step of [ports.passGates, ports.askApproval, ports.sendSaved]) {
    if (!owns()) return wait("the cloud assignment changed");
    const pending = await step(worker);
    if (pending) return wait(pending);
  }
  if (!isLanded()) return wait("waiting for confirmed task completion on the board");
  if (!owns()) return wait("the cloud assignment changed");
  const brought = await ports.deliver(worker, tip, owns);
  if (brought.kind === "waits") return wait(brought.reason);
  if (brought.kind === "back") return brought;
  return { kind: "next", row: { ...worker, cloud: { ...worker.cloud!, delivered: tip } } };
}

const LEFT: Record<Leaving["why"], string> = { stopped: "stopped tracking the cloud worker", back: "was brought back to this computer", silent: "went quiet in the cloud" };

export async function handOver(ports: EndPorts, worker: Worker, { why, tip, words, answerConfirmed }: { answerConfirmed?: boolean; why: Leaving["why"]; tip?: string; words?: string }, isLanded: IsLanded): Promise<Answer<Worker>> {
  const cloud = worker.cloud!, { branch, base, carried, lastWords } = cloud;
  const own = tip !== undefined && tip !== carried && tip !== base ? stayed(branch, tip) : undefined;
  const saying = (each: LastWords) => ({ kind: "next", row: { ...worker, cloud: { ...cloud, lastWords: each } } } as const);
  if (!lastWords || lastWords.tip !== tip) {
    const answer = ports.leaveQuestion(worker, answerConfirmed), { text: before, basedOn } = ports.noteNow(worker);
    const text = words || own || answer ? [words, answer, own, ...previousBranches(before, branch)].filter(Boolean).join("\n\n") : undefined;
    return saying({ at: isoTimestamp(new Date(ports.now())), ...(tip !== undefined && { tip }), ...(text !== undefined && { text }), ...(basedOn && { basedOn }) });
  }
  const { text } = lastWords;
  if (text !== undefined && !lastWords.isWritten) {
    const unkept = await ports.note(worker, { ...lastWords, text });
    return unkept ? wait(unkept) : saying({ ...lastWords, isWritten: true });
  }
  const leaves = cloud.leaves ?? { by: ports.now(), why };
  const done = await end(ports, { ...worker, cloud: { ...cloud, leaves, ...(own && { stayed: tip }) } }, why, isLanded);
  if (done.kind === "next") ports.tellDisplaced(worker);
  return done;
}

async function end({ sendSaved, measure, now }: EndPorts, worker: Worker, why: Leaving["why"] | "finished", isLanded: IsLanded): Promise<Answer<Worker>> {
  const stays = await sendSaved(worker);
  if (stays) return wait(stays);
  if (!isLanded()) return wait("the board did not keep a tick of it, so it is made again");
  return { kind: "next", row: ended(worker, why === "finished" ? "finished its phase" : LEFT[why], { ...await measure(worker), ...(worker.cloud?.leaves?.why === "stopped" && why === "stopped" && { stoodDown: true as const }) }, now()) };
}
