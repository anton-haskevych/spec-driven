import type { CrewFacts } from "../../crew/crew-facts";
import { type SentFor } from "../../crew/review-launches";
import type { ProjectCrews } from "../../crew/project-crews";
import { askingCrew } from "./asking-crew";

// What the steps of a release need to know of the crew that takes them, as it is at one moment.
export interface ReleasingCrew {
  runner: string;
  sentFor: SentFor;
  // Asked again right before a push.
  isOurs(): boolean;
}

export function releasingCrew(facts: CrewFacts, { store }: ProjectCrews, by: string): ReleasingCrew {
  const { run } = facts;
  return { runner: run.runner, sentFor: askingCrew(facts).sentFor, isOurs: () => store.read().runs.some(({ id, overseer, state }) => id === run.id && overseer === by && state === "running") };
}
