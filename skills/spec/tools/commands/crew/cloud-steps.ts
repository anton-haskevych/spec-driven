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
  // The main folder. Claude is started from there: it was asked whether to trust that one long ago.
  root: string;
  deps: CrewDeps;
  folder: CloudSteps["folder"];
}

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function cloudSteps({ crews, root, deps, folder, toldTo, objection }: Launching): CloudSteps {
  const { hub } = crews;
  return {
    folder, objection,
    claim: async (worker) => claimForWorker({ hub, root, deps }, worker),
    async publish(worker) {
      const { cwd = root } = worker, git = gitAt(cwd, deps.runner), head = git.out(["rev-parse", "HEAD"]);
      if (!head.ok) return head;
      // Its work comes home there, so origin has to have it.
      const pushed = push(git, phaseBranchOf(crews, deps, worker, cwd), head.value);
      return pushed.kind === "done" ? head : refuse(pushed.kind === "waits" ? pushed.reason : pushed.text);
    },
    async brief(worker, instructions) {
      const { cwd = root, title } = worker, text = briefFor(cwd, deps, worker, { notes: toldTo(worker).notes, instructions });
      return text.ok ? { ok: true, value: { cwd: root, title, prompt: text.value } } : text;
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
