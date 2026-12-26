import { gitAt } from "../../core/git";
import { leasePush } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { defaultBranch } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import type { CloudSteps } from "../../crew/actions/launch-cloud";
import { claimForWorker } from "../../crew/claim-for-worker";
import { cloudBrief, type CloudAssignment } from "../../crew/cloud-brief";
import type { CrewDeps } from "../../crew/deps";
import { push } from "../../crew/land-cloud";
import { prepareCloudBranch } from "../../crew/prepare-cloud-branch";
import { keepUnsaid } from "../../crew/run-notes";
import { bookkeeping } from "../../hub/change";
import type { LaunchWorld } from "../../crew/launch-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { readPlansAt } from "../../plan/read-plans";
import { laneSpecBranch } from "../../pr/groups";
import { layoutIn } from "../../pr/load-layout";
import { phaseBranchOf } from "./in-its-name";

// What a cloud launch does with this computer's Git, board and hub.

interface Launching extends Pick<LaunchWorld, "toldTo" | "objection"> {
  crews: ProjectCrews;
  // Where the overseer sits, which can be any folder of the clone.
  root: string;
  // Claude is started from the clone's main folder. It was asked long ago whether to trust that one, and there a person names
  // their environment for all folders: Git ignores that file, so a new folder has none.
  mainFolder(worker: Worker): string | undefined;
  deps: CrewDeps;
  folder: CloudSteps["folder"];
}

export const RESTART_THEM = "Open sessions here with an older plugin can't use the board any more. Each has to be restarted and then load /spec again, because a resumed chat goes on with the old plugin until it does.";

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function cloudSteps({ crews, root, mainFolder, deps, folder, toldTo, objection }: Launching): CloudSteps {
  const { hub } = crews;
  return {
    folder, objection,
    async claim(worker) {
      // Asked as late as this: from here on an older plugin would take it for a worker that is gone.
      const stopped = bookkeeping.stopPluginsWithoutCloud(hub);
      if (!stopped.ok) return stopped;
      if (stopped.value && worker.run !== undefined) keepUnsaid(hub, worker.run, RESTART_THEM);
      return claimForWorker({ hub, root, deps }, worker);
    },
    async publish(worker) {
      const { cwd = root } = worker, git = gitAt(cwd, deps.runner);
      const at = phaseBranchOf(crews, deps, worker, cwd);
      const layout = layoutIn(readPlansAt(root, deps, deps.now()), root, worker.spec);
      if (!layout) return refuse(`cannot read the branch layout for ${worker.spec}`);
      const shared = laneSpecBranch(layout, at.branch);
      const head = prepareCloudBranch(git, at.branch, shared ? [shared, at.main] : []);
      if (!head.ok) return head;
      const pushed = push(git, at, head.value);
      return pushed.kind === "done" ? head : refuse(pushed.kind === "waits" ? pushed.reason : pushed.text);
    },
    async brief(worker, instructions) {
      const { cwd = root, title } = worker, text = briefFor(cwd, deps, worker, { notes: toldTo(worker).notes, instructions });
      return text.ok ? { ok: true, value: { cwd: mainFolder(worker) ?? root, title, prompt: text.value } } : text;
    },
    async cut({ cwd = root }, { branch, base }) {
      const ref = `refs/heads/${branch}`, made = leasePush(gitAt(cwd, deps.runner), ref, "", `${base}:${ref}`);
      return made.kind === "pushed" ? { ok: true, value: undefined } : refuse(`${branch} could not be made on origin${made.kind === "offline" ? ` (${made.reason})` : ""}`);
    },
  };
}

type Briefed = Pick<Worker, "spec" | "target" | "branch" | "cloud">;

// Also asked before anything is taken, to hear whether it refuses.
export function briefFor(tree: string, deps: CrewDeps, { spec, target, branch = "", cloud }: Briefed, said: Pick<CloudAssignment, "notes" | "instructions">): Result<string> {
  const folder = resolveSpec(tree, spec), plans = readPlansAt(tree, deps, deps.now());
  if (typeof folder === "string") return refuse(folder);
  const state = plans.state(folder), phase = state.phases.find(({ id }) => id === target), layout = layoutIn(plans, tree, spec);
  const sharedBranch = (layout && laneSpecBranch(layout, branch)) ?? defaultBranch(tree, deps.runner);
  if (!phase || !sharedBranch) return refuse(phase ? "nobody can tell the default branch" : `phase ${target} is not in ${spec}`);
  return cloudBrief(tree, { state, phase, assignment: { branch: cloud?.branch ?? "", phaseBranch: branch, sharedBranch, ...said } });
}
