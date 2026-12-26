import type { Action, Answer, Gate } from "../../core/run-action";
import { describeLiveness, type Liveness } from "../../runtime/liveness";
import type { KnownWorker, Message, SendAttempt, WorkerHost } from "../../runtime/worker-host";
import type { Result } from "../../core/result";
import { occupies, type Closing, type Crews, type Worker } from "../rules/crews";
import { numbered } from "../message-text";
import { wokenUp } from "../rules/slots";
import { afterLostMessage, afterMessage, ended, fateOfMessage } from "../rules/worker-life";

export interface MessagePorts {
  me: string;
  hostOf(worker: Worker): Pick<WorkerHost, "send" | "findSend">;
  known(worker: Worker): KnownWorker;
  liveness(worker: Worker): Promise<Liveness>;
  measure(worker: Worker): Promise<Closing>;
  crews(): Crews;
  now(): number;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Saved together with the message, so neither is there without the other.
type AlsoSaved = (worker: Worker, sent: SendAttempt) => Worker;

export interface Telling {
  also?: AlsoSaved;
  // Saved instead when its host turned the message down.
  tried?(worker: Worker, number: number, busy: boolean): Worker;
  // Said before under this number, in the same words. A cloud worker does nothing twice for one number.
  number?: number;
  // The newest message it confirmed. The ones between that and this one may never have arrived.
  confirmed?: number;
  boundary?: string;
}

// Writes to a worker once. An earlier message is settled first, because only one can be on its way.
export function tell(ports: MessagePorts, message: Message, telling: Telling = {}): Action<Worker> {
  const settle = settleMessage(ports);
  let sent = false, turnedDown: string | undefined;
  return (worker) => {
    if (turnedDown !== undefined && !worker.message) return async () => wait(turnedDown!);
    if (worker.message || sent) return settle(worker);
    if (worker.state === "starting" || worker.state === "uncertain") return async () => wait("it is still starting");
    sent = true;
    return (gate) => send(ports, worker, { message, telling, isTurnedDown: (why) => { turnedDown = why; } }, gate);
  };
}

// Finds out what came of a message. It never sends one.
export function settleMessage(ports: MessagePorts): Action<Worker> {
  return (worker) => worker.message && (() => lookUp(ports, worker));
}

// A worker that left takes its slot, target and folder again in the same change that says a message is on its way, so
// nobody gives them away while it wakes.
function inItsPlace({ crews, now }: MessagePorts, worker: Worker): Result<Worker> {
  return occupies(worker) ? { ok: true, value: worker } : wokenUp(crews(), worker, now());
}

async function send(ports: MessagePorts, worker: Worker, { message, telling: { also = (row) => row, tried = (row) => row, number: again, confirmed, boundary }, isTurnedDown }: { message: Message; telling: Telling; isTurnedDown(why: string): void }, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const { hostOf, known, me, now } = ports;
  let telling = worker;
  const { cloud } = worker, last = cloud?.lastNumber ?? 0, number = cloud && (again ?? last + 1);
  const text = number === undefined ? message.text : numbered(number, message.text, confirmed);
  const outcome = await hostOf(worker).send(known(worker), { ...message, text }, async (attempt, issue) => {
    const placed = inItsPlace(ports, worker);
    if (!placed.ok) return placed.reason;
    const before = (number && cloud?.boundaries?.[number]) || boundary || "";
    const numberedAttempt = number ? { ...attempt, number, boundary: before, ...(message.stop && { stop: true as const }) } : attempt;
    const updated = cloud && number && { ...cloud, ...(attempt.cloudTurn && { turn: attempt.cloudTurn }), lastNumber: Math.max(last, number), boundaries: { ...cloud.boundaries, [number]: before } };
    const row = also({ ...placed.value, message: numberedAttempt, ...(updated && { cloud: updated }), sender: me, sentAt: now() }, attempt);
    return gate(row, () => {
      telling = row;
      issue();
    });
  });
  if (outcome.kind === "ended" && message.stop && cloud?.leaves) {
    const { retry: _, ...request } = cloud.leaves;
    const leaves = { ...request, remoteEnded: true as const };
    return wait(gate({ ...worker, cloud: { ...cloud, leaves } }, () => {}) ?? outcome.reason);
  }
  if (outcome.kind === "busy" || outcome.kind === "not-delivered" || outcome.kind === "ended") {
    if (telling === worker && outcome.kind !== "busy") return wait(outcome.reason);
    if (cloud && number !== undefined) {
      const reserved = { ...worker, cloud: { ...cloud, lastNumber: Math.max(last, number) } };
      return wait(gate(tried(reserved, number, outcome.kind === "busy"), () => {}) ?? outcome.reason);
    }
    isTurnedDown(outcome.reason);
    return next(worker);
  }
  if (outcome.kind === "uncertain") return wait(outcome.reason);
  // Its host only took the message. The lookup says whether it arrived.
  if (outcome.turn !== undefined && telling.message) return next({ ...telling, message: { ...telling.message, accepted: outcome.turn } });
  return next(afterMessage(telling));
}

async function lookUp({ hostOf, known, liveness, measure, now }: MessagePorts, worker: Worker): Promise<Answer<Worker>> {
  const { message } = worker;
  if (!message) return wait("nothing was sent to it");
  const { kind: lookup } = await hostOf(worker).findSend(known(worker), message);
  const seen = await liveness(worker);
  const fate = fateOfMessage(worker, { lookup, liveness: seen }, now());
  if (fate === undefined) return wait("nobody can tell yet whether its message arrived");
  if (fate === "never arrived") return next(afterLostMessage(worker));
  if (fate === "arrived") return next(afterMessage(worker));
  return next(ended(worker, describeLiveness(seen) + ". Nobody knows whether its last message arrived", await measure(worker), now()));
}
