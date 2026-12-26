import { claimsOf } from "../../claims/claim-store";
import { claimRef } from "../../claims/remote-payload";
import { gitAt } from "../../core/git";
import { leasePush } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { defaultBranch } from "../../core/run";
import { docsOf } from "../../core/spec-docs";
import { resolveSpec } from "../../core/spec-folders";
import type { CloudSteps } from "../../crew/actions/launch-cloud";
import { claimForWorker } from "../../crew/claim-for-worker";
import { cloudBrief, type CloudAssignment } from "../../crew/cloud-brief";
import type { CrewDeps } from "../../crew/deps";
import { push } from "../../crew/land-cloud";
import { unseenInCloud } from "../../crew/left-work";
import { changedCheckout, changedRefs, prepareCloudBranch, type CloudBase } from "../../crew/prepare-cloud-branch";
import { keepUnsaid } from "../../crew/run-notes";
import { bookkeeping } from "../../hub/change";
import type { LaunchWorld } from "../../crew/launch-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import { cloudKey, type Worker } from "../../crew/rules/crews";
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

function publishPhase({ crews, root, deps }: Pick<Launching, "crews" | "root" | "deps">, worker: Worker): Result<CloudBase> {
  const { cwd = root } = worker, git = gitAt(cwd, deps.runner);
  const at = phaseBranchOf(crews, deps, worker, cwd);
  const layout = layoutIn(readPlansAt(root, deps, deps.now()), root, worker.spec);
  if (!layout) return refuse(`cannot read the branch layout for ${worker.spec}`);
  const shared = laneSpecBranch(layout, at.branch);
  const claims = claimsOf(crews.hub, worker.project);
  if (!claims.ok) return claims;
  const own = claims.value.find(c => c.spec === worker.spec && c.phase === worker.target && c.session === worker.session);
  if (!own?.sha) return refuse("the cloud worker's claim is missing");
  const claim: [string, string] = [claimRef(worker.spec, worker.target), own.sha];
  const result = prepareCloudBranch(git, at.branch, shared ? [shared, at.main] : [], claim);
  if (!result.ok) return result;
  const { head } = result.value;
  const pushed = push(git, { ...at, gate(branch, leaving) {
    if (branch !== at.branch) return { reason: `expected ${at.branch} instead of ${branch}` };
    const reason = changedCheckout(git, branch, head) ?? unseenInCloud(cwd, deps.runner) ?? changedRefs(git, new Map([claim]));
    return reason ? { reason } : at.gate(branch, leaving);
  } }, head);
  if (pushed.kind !== "done") return refuse(pushed.kind === "waits" ? pushed.reason : pushed.text);
  return result;
}

export function cloudSteps({ crews, root, mainFolder, deps, folder, toldTo, objection }: Launching): CloudSteps {
  const { hub } = crews;
  const prepared = new Map<string, CloudBase>();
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
      const result = publishPhase({ crews, root, deps }, worker);
      if (!result.ok) return result;
      prepared.set(worker.id, result.value);
      return { ok: true, value: result.value.head };
    },
    async brief(worker, instructions) {
      const { cwd = root, title } = worker, text = briefFor(cwd, deps, worker, { notes: toldTo(worker).notes, instructions });
      return text.ok ? { ok: true, value: { cwd: mainFolder(worker) ?? root, title, prompt: text.value } } : text;
    },
    async cut({ cwd = root, id, branch: lane }, { branch, base }) {
      const start = prepared.get(id), git = gitAt(cwd, deps.runner);
      if (!start || start.head !== base || start.branch !== lane) return refuse("the prepared cloud branch changed");
      const ref = `refs/heads/${branch}`, made = leasePush(git, ref, "", `${base}:${ref}`);
      if (made.kind !== "pushed") return refuse(`${branch} could not be made on origin${made.kind === "offline" ? ` (${made.reason})` : ""}`);
      const reason = changedRefs(git, new Map(start.refs).set(ref, base)) ?? changedCheckout(git, lane, base) ?? unseenInCloud(cwd, deps.runner);
      return reason ? refuse(reason) : { ok: true, value: undefined };
    },
  };
}

type Briefed = Pick<Worker, "spec" | "target" | "branch" | "cloud"> & Partial<Pick<Worker, "host">>;

// Also asked before anything is taken, to hear whether it refuses.
export function briefFor(tree: string, deps: CrewDeps, { spec, target, branch = "", cloud, host = "claude" }: Briefed, said: Pick<CloudAssignment, "notes" | "instructions">): Result<string> {
  const folder = resolveSpec(tree, spec), plans = readPlansAt(tree, deps, deps.now());
  if (typeof folder === "string") return refuse(folder);
  const file = plans.joined(spec)?.phases.find(p => p.id === target)?.file;
  const base = cloud?.base;
  const text = base && file ? gitAt(folder.dir, deps.runner).out(["show", `${base}:./${file}`]) : undefined;
  if (text && (!text.ok || !text.value)) return refuse(`the text of phase ${target} can't be read at ${base}`);
  const state = plans.state(folder, text ? path => path === file ? text.value : docsOf(folder).read(path) : undefined);
  const phase = state.phases.find(({ id }) => id === target), layout = layoutIn(plans, tree, spec);
  const lane = layout && laneSpecBranch(layout, branch);
  const sharedBranch = lane ?? defaultBranch(tree, deps.runner);
  if (!phase || !sharedBranch) return refuse(phase ? "nobody can tell the default branch" : `phase ${target} is not in ${spec}`);
  return cloudBrief(tree, { provider: deps.hosts[cloudKey(host)].instructions, state, phase, assignment: { branch: cloud?.branch ?? "", phaseBranch: branch, sharedBranch,
    ...(base && { base }), ...(lane && { preparedLane: true }), ...said } });
}
