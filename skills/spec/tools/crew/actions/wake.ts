import type { Action, Answer, Gate } from "../../core/run-action";
import type { RuntimeId } from "../../runtime/sessions";
import type { Liveness } from "../../runtime/liveness";
import type { KnownWorker, Message, WorkerHost } from "../../runtime/worker-host";
import { occupies, type Crews, type Worker } from "../rules/crews";
import { wokenUp } from "../rules/slots";
import { afterWakeLookup } from "../rules/worker-life";

export interface WakePorts {
  me: string;
  hosts: Record<RuntimeId, Pick<WorkerHost, "send" | "findSend">>;
  known(worker: Worker): KnownWorker;
  liveness(worker: Worker): Promise<Liveness>;
  crews(): Crews;
  now(): number;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Writes to a worker that ended. It takes its slot, target and folder again in the same change that says a message is on its
// way, so nobody gives them away while it wakes.
export function wake(ports: WakePorts, message: Message): Action<Worker> {
  const settle = settleWake(ports);
  let sent = false;
  return (worker) => {
    if (sent || occupies(worker)) return settle(worker);
    sent = true;
    return (gate) => send(ports, worker, message, gate);
  };
}

// Finds out what came of a message. It never sends one.
export function settleWake(ports: WakePorts): Action<Worker> {
  return (worker) => worker.wake && (() => lookUpWake(ports, worker));
}

async function send({ hosts, known, crews, me, now }: WakePorts, left: Worker, message: Message, gate: Gate<Worker>): Promise<Answer<Worker>> {
  let waking = left;
  const outcome = await hosts[left.host].send(known(left), message, async (attempt, issue) => {
    const woken = wokenUp(crews(), left, now());
    if (!woken.ok) return woken.reason;
    const row = { ...woken.value, wake: attempt, sender: me, sentAt: now() };
    return gate(row, () => {
      waking = row;
      issue();
    });
  });
  if (outcome.kind === "not-delivered") return waking === left ? wait(outcome.reason) : next(left);
  if (outcome.kind === "uncertain") return wait(outcome.reason);
  // Its host only took the message. The lookup says whether it arrived.
  if (outcome.turn !== undefined && waking.wake) return next({ ...waking, wake: { ...waking.wake, accepted: outcome.turn } });
  const { wake: _, ...rest } = waking;
  return next({ ...rest, state: "started" });
}

async function lookUpWake({ hosts, known, liveness, now }: WakePorts, worker: Worker): Promise<Answer<Worker>> {
  const { wake: attempt } = worker;
  if (!attempt) return wait("nothing was sent to it");
  const delivered = (await hosts[worker.host].findSend(known(worker), attempt)).kind === "found";
  const after = afterWakeLookup(worker, { delivered, liveness: await liveness(worker) }, now());
  return after ? next(after) : wait("nobody can tell yet whether its message arrived");
}
