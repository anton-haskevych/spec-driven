import { startRefusal } from "../../crew/rules/takeover";
import { seamsOf } from "../../core/git-seams";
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
  const seams = seamsOf(deps);
  return { ...deps, seams: { ...seams, recordPorts(git, start) {
    const ports = seams.recordPorts(git, start);
    if (!ports) return;
    return { ...ports, port: { ...ports.port, push(commit, lease) {
      const reason = crew.stopped();
      return reason ? { kind: "failed", reason } : ports.port.push(commit, lease);
    } } };
  } } };
}
