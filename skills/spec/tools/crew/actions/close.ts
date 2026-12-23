import type { Action, Answer } from "../../core/run-action";
import { describeLiveness, type Liveness } from "../../runtime/liveness";
import { isSession, occupies, sameWork, type Closing, type Crews, type Worker } from "../rules/crews";
import { cameBack } from "../rules/slots";
import { ended } from "../rules/worker-life";

export interface ClosePorts {
  // Asks its host now. An earlier answer can be about a turn that is over.
  liveness(worker: Worker): Promise<Liveness>;
  // What it left in its folder and on the board. Saved with its end, so nobody starts the phase again before it is counted.
  measure(worker: Worker): Promise<Closing>;
  // The session of a start that was given up, when it arrived after all.
  lateSession(worker: Worker): Promise<string | undefined>;
  crews(): Crews;
  now(): number;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Gives the slot back as soon as the end is proven. Its claim goes back in a step of its own, so an origin that doesn't
// answer keeps no slot.
export function close({ liveness, measure, now }: ClosePorts): Action<Worker> {
  return (worker) => worker.state !== "started" ? undefined : async () => {
    const seen = await liveness(worker);
    return seen.kind === "ended" ? next(ended(worker, describeLiveness(seen), await measure(worker), now())) : wait(describeLiveness(seen));
  };
}

// Notices a worker that runs although it left: somebody resumed it, or its start arrived too late. A session that gave its
// phase back goes on with something else. That is no return.
export function watchLeft(ports: ClosePorts): Action<Worker> {
  return (worker) => occupies(worker) || worker.state === "released" ? undefined : () => watch(ports, worker);
}

// The next try has the same title and folder. Until its row knows its session, a session that turned up may be that one.
// Claude lists the short id, and a worker that claimed its phase has the full one.
const isOfAnother = ({ workers }: Crews, worker: Worker, session: string) => workers.some((other) => other.id !== worker.id
  && (isSession(other, session) || isSession({ session }, other.session ?? "") || (occupies(other) && other.session === undefined && sameWork(other, worker))));

async function watch({ liveness, lateSession, crews }: ClosePorts, worker: Worker): Promise<Answer<Worker>> {
  const session = worker.session ?? await lateSession(worker);
  if (session === undefined || (worker.session === undefined && isOfAnother(crews(), worker, session))) return wait("it never arrived");
  const found = { ...worker, session };
  const seen = await liveness(found);
  if (seen.kind === "running") {
    const back = cameBack(crews(), found);
    return back.astray && worker.astray ? wait("it runs again, and its place was taken") : next(back);
  }
  if (!worker.astray || seen.kind !== "ended") return wait(describeLiveness(seen));
  const { astray: _, ...rest } = worker;
  return next(rest);
}
