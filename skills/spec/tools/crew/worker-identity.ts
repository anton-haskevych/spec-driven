import type { KnownWorker, StartIdentity } from "../runtime/worker-host";
import type { Worker } from "./rules/crews";
import { assignmentLine } from "./brief";
import { traitsOf } from "./host-traits";

export function knownWorker(worker: Worker): KnownWorker {
  const { id, kind, spec, target, title, cwd = "", launch = {}, turn, shutdown, digest, session = "" } = worker;
  const { shortIds, assignedBy } = traitsOf(worker);
  const known = { id: shortIds ? session.split("-")[0]! : session, title };
  if (!assignedBy || turn === undefined) return known;
  return { ...known, assignment: {
    source: assignedBy, cwd, firstTurn: turn, revision: launch.revision ?? "", launchKey: id, ...(shutdown !== undefined && { shutdown }),
    words: [kind, spec, target, ...(launch.hold ? ["hold"] : [])],
    headline: assignmentLine({ spec, target: kind === "execute" ? { phase: target } : { group: target }, tree: cwd }),
    accepts: (sent) => digest === undefined || digest === sent,
  } };
}

// What its host needs to find a start again.
export function startOf({ title, cwd, sentAt, thread, digest }: Worker): StartIdentity {
  return {
    title, cwd: cwd ?? "", ...(sentAt !== undefined && { sentAt: new Date(sentAt).toISOString() }),
    ...(thread !== undefined && digest !== undefined && { thread: { id: thread, digest } }),
  };
}
