import { delegateAfterSelection } from "./coordinator-start";
import { claudeAt, workerHosts } from "./worker-hosts";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";

export function executionDeps(): CrewDeps {
  return { ...systemCrewDeps(workerHosts), claudeAt, afterSelection: delegateAfterSelection };
}
