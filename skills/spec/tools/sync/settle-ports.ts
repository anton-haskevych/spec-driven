import { runsFromSource } from "../core/from-source";
import { gitAt } from "../core/git";
import { allowedStatuses } from "../core/taxonomy";
import type { Hub } from "../hub/open";
import { releaseGitHub } from "../pr/release-github";
import type { RecordPort } from "../record/ref";
import type { Clone } from "./main-folder";
import type { BoardSettlePorts } from "./settle";

// The only place that builds them. The record's port comes from whoever opened the clone, which reads its history with it.
export function settlePorts(hub: Hub, project: string, { cwd, runner, network }: Clone, record: RecordPort, now: () => number): BoardSettlePorts {
  return {
    hub, project, now, record,
    git: gitAt(cwd, runner),
    github: (branch) => releaseGitHub(cwd, project, branch, network),
    source: runsFromSource(),
    allowedStatuses: () => allowedStatuses(cwd),
  };
}
