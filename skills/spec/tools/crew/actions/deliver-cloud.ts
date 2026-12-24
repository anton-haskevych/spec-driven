import type { Answer } from "../../core/run-action";
import type { ReturnReason } from "../rules/cloud-run";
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
  // Asks for an approval that is still open, so that nobody starts the phase only for that. Answers with what is in the way.
  askApproval(worker: Worker): Promise<string | undefined>;
  // Checks the spec and brings the phase's branch to where finished work goes. A second time changes nothing.
  deliver(worker: Worker, tip: string): Promise<Brought>;
  // The hand-off note of its phase. Answers with why it could not be kept.
  note(worker: Worker, text: string): Promise<string | undefined>;
  // Waits until what was saved in its name is on the board. Answers with why some of it stays.
  sendSaved(worker: Worker): Promise<string | undefined>;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);

// Whether everything it finished is ticked, asked of the board as it is after the sending.
type IsLanded = () => boolean;

export async function deliver(ports: EndPorts, worker: Worker, tip: string, isLanded: IsLanded): Promise<Answer<Worker> | Extract<Brought, { kind: "back" }>> {
  const unasked = await ports.askApproval(worker);
  if (unasked) return wait(unasked);
  const brought = await ports.deliver(worker, tip);
  if (brought.kind === "waits") return wait(brought.reason);
  return brought.kind === "back" ? brought : end(ports, worker, "finished its phase", isLanded);
}

export async function handOver(ports: EndPorts, worker: Worker, { tip, words }: { tip?: string; words?: string }, isLanded: IsLanded): Promise<Answer<Worker>> {
  const { branch, base, carried } = worker.cloud!;
  const stayed = tip !== undefined && tip !== carried && tip !== base;
  const text = [words, stayed && `Its last commits did not fit on the phase's branch. They are on origin/${branch}, up to ${tip.slice(0, 7)}.`].filter(Boolean).join("\n\n");
  const unkept = text ? await ports.note(worker, text) : undefined;
  return unkept ? wait(unkept) : end(ports, worker, "was closed before it finished", isLanded);
}

async function end({ sendSaved, measure, now }: EndPorts, worker: Worker, why: string, isLanded: IsLanded): Promise<Answer<Worker>> {
  const stays = await sendSaved(worker);
  if (stays) return wait(stays);
  if (!isLanded()) return wait("the board did not keep a tick of it, so it is made again");
  return { kind: "next", row: ended(worker, why, await measure(worker), now()) };
}
