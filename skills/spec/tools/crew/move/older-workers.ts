import type { NotMoved } from "../project-crews";
import { nameOf, type Worker } from "../rules/crews";
import type { Need } from "../rules/worker-need";
import { knownWorker } from "../worker-identity";

// The workers of the older version a clone waits for, and what its reader can do about them.

export interface OlderWorker {
  worker: Worker;
  // What it needs before it goes on. Undefined when it just works.
  waitsFor?: Exclude<Need, { kind: "nothing" | "ended" | "unknown" }>;
}

export function waitingForOlder(running: readonly OlderWorker[], where: string): NotMoved {
  const standing = running.filter(({ waitsFor }) => waitsFor);
  const names = running.map(({ worker }) => nameOf(worker)).join(", ");
  const why = running.length === 1 ? `1 worker of the older version still runs ${where}: ${names}. New workers start when it is finished.`
    : `${running.length} workers of the older version still run ${where}: ${names}. New workers start when they are finished.`;
  return { why: [why, ...standing.map(whatToDo)].join(" "), waits: true, standing: standing.map(({ worker }) => worker.id) };
}

function whatToDo({ worker, waitsFor }: OlderWorker): string {
  const { run, session, title, cwd } = worker;
  const who = `The worker on ${nameOf(worker)}`;
  const attach = `claude attach ${knownWorker(worker).id}`;
  if (waitsFor?.kind === "person") return `${who} waits for ${waitsFor.waitingFor}. Ask the user to open it: ${attach}.`;
  const stopped = `${who} stopped and still has its phase.`;
  // A person's own session isn't Claude's to attach to.
  if (run === undefined) return `${stopped} Ask the user to answer or close session ${session}${cwd ? ` in ${cwd}` : ""}.`;
  return `${stopped} SendMessage "${title}" with an answer or "Hand off now", or ask the user to close it there: ${attach}.`;
}
