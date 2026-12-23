import { crewId } from "../runtime/identity";
import type { KnownWorker } from "../runtime/worker-host";
import { assignmentLine } from "./brief";
import { workerTitle } from "./reservations-document";
import { bootstrapPin, type WorkerHandle } from "./worker-ownership";

// What its host needs to recognize a worker, taken from its reservation.
export function knownWorker({ session, turn, reservation: r }: WorkerHandle): KnownWorker {
  const { spec, kind, id } = r.target;
  const { bootstrap, shutdown, hold } = r.checkout ?? {};
  return { id: session.source.runtime === "claude" ? turn : crewId(session), title: workerTitle(r.target), assignment: {
    source: session.source, cwd: r.cwd, firstTurn: turn, revision: r.revision, launchKey: r.launchKey, ...(shutdown && { shutdown }),
    words: [kind, spec, id, ...(hold ? ["hold"] : [])],
    headline: assignmentLine({ spec, target: kind === "execute" ? { phase: id } : { group: id }, tree: r.cwd }),
    accepts: digest => !bootstrap || bootstrap === bootstrapPin(r, session, digest),
  } };
}
