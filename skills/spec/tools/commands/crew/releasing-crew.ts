import { startRefusal } from "../../crew/rules/takeover";
import { recordPortsOf } from "../../sync/write-ports";
import type { CrewDeps } from "../../crew/deps";
import type { CrewFacts } from "../../crew/crew-facts";
import { type SentFor } from "../../crew/review-launches";
import type { ProjectCrews } from "../../crew/project-crews";
import { askingCrew } from "./asking-crew";

// What the steps of a release need to know of the crew that takes them, as it is at one moment.
export interface ReleasingCrew {
  runner: string;
  sentFor: SentFor;
  // Asked again right before a push.
  stopped(): string | undefined;
}

export function releasingCrew(facts: CrewFacts, { store }: ProjectCrews, by: string): ReleasingCrew {
  const { run } = facts;
  return { runner: run.runner, sentFor: askingCrew(facts).sentFor, stopped: () => startRefusal(store.read().runs.find(({ id }) => id === run.id), by) };
}

export function whileRunning(deps: CrewDeps, crew: ReleasingCrew): CrewDeps {
  return { ...deps, seams: { ...deps.seams, recordPorts(git) {
    const ports = recordPortsOf(git, deps);
    if (!ports) return;
    return { ...ports, port: { ...ports.port, push(commit, lease) {
      const reason = crew.stopped();
      return reason ? { kind: "failed", reason } : ports.port.push(commit, lease);
    } } };
  } } };
}
