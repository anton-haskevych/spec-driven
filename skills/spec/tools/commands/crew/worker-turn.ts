import { digest } from "../../core/digest";
import { carryObserved, cloudWorkersFor } from "../../crew/actions/carry-cloud";
import { occupies } from "../../crew/rules/crews";
import { cloudPorts } from "./cloud-ports";
import { crewWorkers } from "./crew-workers";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";

export async function workerTurn(root: string, crews: ProjectCrews, deps: CrewDeps, [run, by, id, expected]: readonly string[]) {
  if (!run || !by || !id || !expected) throw Error("missing worker identity");
  const rows = crews.store.read(), owner = rows.runs.find(each => each.id === run);
  const worker = cloudWorkersFor(rows, run, deps.now().getTime()).find(each => each.id === id);
  if (!worker || !owner || owner.project !== crews.project || (owner.overseer && owner.overseer !== by)) return;
  const ports = cloudPorts({ crews, deps, run, by }, crewWorkers(crews, root, deps));
  const branch = occupies(worker) ? (await ports.readBranches([worker], "local")).get(id) : undefined;
  if (digest([worker, branch?.ok ? branch.value.tip : undefined]) !== expected) throw Error("worker changed during collection");
  return carryObserved(ports, { store: crews.store, run, by }, worker, branch);
}
