import { delegateAfterSelection } from "./coordinator-start";
import { workerHosts } from "./worker-hosts";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";

export function executionDeps(): CrewDeps {
  return { ...systemCrewDeps(workerHosts), afterSelection: delegateAfterSelection };
}
