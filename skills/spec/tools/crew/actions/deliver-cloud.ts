import type { Answer } from "../../core/run-action";
import type { Leaving, ReturnReason } from "../rules/cloud-run";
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
  deliver(worker: Worker, tip: string): Promise<Brought>;
  // Closes a question that waits for a person and is on no board. Answers with what a person said to it and it did not confirm.
  leaveQuestion(worker: Worker): string | undefined;
  // The one note of its phase, as it is now.
  noteNow(worker: Worker): string | undefined;
  // Replaces it. Answers with why it could not be kept.
  note(worker: Worker, text: string): Promise<string | undefined>;
  // Waits until what was saved in its name is on the board. Answers with why some of it stays.
  sendSaved(worker: Worker): Promise<string | undefined>;
}

const stayed = (branch: string, tip: string) => `Its last commits did not fit on the phase's branch. They are on origin/${branch}, up to ${tip.slice(0, 7)}.`;
// A note replaces the one before it. Nobody may have brought those commits home yet.
const stayedBefore = (note = "") => note.split("\n").filter((line) => line.startsWith("Its last commits did not fit"));

const wait = (reason: string) => ({ kind: "wait", reason } as const);

// Whether everything it finished is ticked, asked of the board as it is after the sending.
type IsLanded = () => boolean;

export async function deliver(ports: EndPorts, worker: Worker, tip: string, isLanded: IsLanded): Promise<Answer<Worker> | Extract<Brought, { kind: "back" }>> {
  const unasked = await ports.passGates(worker) ?? await ports.askApproval(worker);
  if (unasked) return wait(unasked);
  const brought = await ports.deliver(worker, tip);
  if (brought.kind === "waits") return wait(brought.reason);
  if (brought.kind === "back") return brought;
  ports.leaveQuestion(worker);
  return end(ports, worker, "finished its phase", isLanded);
}

const LEFT: Record<Leaving["why"], string> = { stopped: "was stopped", back: "was brought back to this computer", silent: "went quiet in the cloud" };

export async function handOver(ports: EndPorts, worker: Worker, { why, tip, words }: { why: Leaving["why"]; tip?: string; words?: string }, isLanded: IsLanded): Promise<Answer<Worker>> {
  const { branch, base, carried } = worker.cloud!;
  const own = tip !== undefined && tip !== carried && tip !== base ? stayed(branch, tip) : undefined;
  const answer = ports.leaveQuestion(worker);
  const text = words || own || answer ? [words, answer, own, ...stayedBefore(ports.noteNow(worker))].filter(Boolean).join("\n\n") : undefined;
  const unkept = text ? await ports.note(worker, text) : undefined;
  const leaves = worker.cloud!.leaves ?? { by: ports.now(), why };
  return unkept ? wait(unkept) : end(ports, { ...worker, cloud: { ...worker.cloud!, leaves, ...(own && { stayed: tip }) } }, LEFT[why], isLanded);
}

async function end({ sendSaved, measure, now }: EndPorts, worker: Worker, why: string, isLanded: IsLanded): Promise<Answer<Worker>> {
  const stays = await sendSaved(worker);
  if (stays) return wait(stays);
  if (!isLanded()) return wait("the board did not keep a tick of it, so it is made again");
  return { kind: "next", row: ended(worker, why, { ...await measure(worker), ...(worker.cloud?.leaves?.why === "stopped" && why === LEFT.stopped && { stoodDown: true as const }) }, now()) };
}
