import { existsSync } from "node:fs";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { Hub } from "../hub/open";
import { pushedBranch } from "../sync/cloud-tips";
import type { CloudSight } from "./cloud-observer";
import { readCloudBranch } from "./read-cloud-branch";
import { hasPushed } from "./rules/cloud-times";
import type { Worker } from "./rules/crews";

// What this computer knows of the branches of cloud workers. The tick, the wait and whoever judges a claim all look through
// this, or two of them would say different things about one worker.
export function cloudSight(hub: Hub, runner: Runner): CloudSight {
  return {
    branch: ({ project, cloud }) => cloud ? pushedBranch(hub, project, cloud.branch) : { ok: false, reason: "it isn't in the cloud" },
    commits({ cwd, cloud }, tip) {
      if (cloud?.base === undefined) return { ok: false, reason: "nobody knows where it began" };
      if (cwd === undefined || !existsSync(cwd)) return { ok: false, reason: "its folder is gone" };
      return readCloudBranch(gitAt(cwd, runner), { base: cloud.base, tip });
    },
  };
}

// Whether a round of this computer saw a push of it, whatever its crew made of that.
export const seenPushing = (hub: Hub) => (worker: Worker): boolean => {
  const branch = worker.cloud && pushedBranch(hub, worker.project, worker.cloud.branch);
  return branch?.ok === true && hasPushed(worker, branch.value);
};
