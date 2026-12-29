import { claimsOf } from "../../claims/claim-store";
import { claimRef } from "../../claims/remote-payload";
import { committedText, gitAt } from "../../core/git";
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
import { verifyStart } from "../../crew/verify-start";
import type { StartFacts } from "../../crew/start-evidence";
import { keepUnsaid } from "../../crew/run-notes";
import { bookkeeping } from "../../hub/change";
import type { LaunchWorld } from "../../crew/launch-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import { cloudKey, type Worker } from "../../crew/rules/crews";
import { previousDelivery } from "../../plan/previous-delivery";
import { readPlansAt, publishedPlansNow, type PlanSource } from "../../plan/read-plans";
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

function cloudLane(root: string, deps: CrewDeps, { spec, target, branch }: Briefed, plans: PlanSource): Result<string | undefined> {
  const layout = layoutIn(plans, root, spec);
  if (!layout || plans.record.kind !== "read" || !plans.record.live) return refuse("cannot read the current branch layout for " + spec);
  const group = [...layout.groups.values()].find(g => g.phases.some(p => p.id === target));
  if (!group || (branch && branch !== group.branch)) return refuse("the lane for " + spec + " " + target + " changed");
  const { gap } = previousDelivery(gitAt(root, deps.runner), plans, spec);
  if (gap?.phases.has(target)) return refuse("the next shared branch is unverified");
  return { ok: true, value: laneSpecBranch(layout, group.branch) };
}

function dispatchProblem({ crews, deps, root }: Pick<Launching, "crews" | "deps" | "root">, worker: Worker, plans: PlanSource, selected?: StartFacts) {
  if (!selected) return;
  const run = crews.store.read().runs.find(r => r.id === worker.run);
  if (!run || run.state !== "running") return "the crew is no longer running";
  return verifyStart(root, deps.runner, plans, { spec: worker.spec, phase: worker.target, branch: worker.branch, person: run.runner, selected });
}

type Prepared = CloudBase & { shared?: string };

function publishPhase({ crews, root, deps }: Pick<Launching, "crews" | "root" | "deps">, worker: Worker, facts?: StartFacts): Result<Prepared> {
  const { cwd = root } = worker, git = gitAt(cwd, deps.runner);
  const at = phaseBranchOf(crews, deps, worker, cwd);
  const plans = publishedPlansNow(root, deps, deps.now());
  const held = dispatchProblem({ root, deps, crews }, worker, plans, facts);
  if (held) return refuse(held);
  const lane = cloudLane(root, deps, worker, plans);
  if (!lane.ok) return lane;
  const shared = lane.value;
  const claims = claimsOf(crews.hub, worker.project);
  if (!claims.ok) return claims;
  const own = claims.value.find(c => c.spec === worker.spec && c.phase === worker.target && c.session === worker.session);
  if (!own?.sha) return refuse("the cloud worker's claim is missing");
  const claim: [string, string] = [claimRef(worker.spec, worker.target), own.sha];
  const sources = shared ? [shared, at.main] : facts?.producers.some(p => p.merges) ? [at.main] : [];
  const result = prepareCloudBranch(git, at.branch, sources, claim, facts);
  if (!result.ok) return result;
  const { head } = result.value;
  const pushed = push(git, { ...at, gate(branch, leaving) {
    if (branch !== at.branch) return { reason: `expected ${at.branch} instead of ${branch}` };
    const reason = changedCheckout(git, branch, head) ?? unseenInCloud(cwd, deps.runner) ?? changedRefs(git, new Map([claim]));
    return reason ? { reason } : at.gate(branch, leaving);
  } }, head);
  if (pushed.kind !== "done") return refuse(pushed.kind === "waits" ? pushed.reason : pushed.text);
  return { ok: true, value: { ...result.value, shared } };
}

export function cloudSteps({ crews, root, mainFolder, deps, folder, toldTo, objection }: Launching): CloudSteps {
  const { hub } = crews;
  const prepared = new Map<string, Prepared>();
  const selected = new Map<string, StartFacts>();
  return {
    folder, objection: worker => objection(worker, facts => selected.set(worker.id, facts)),
    async claim(worker) {
      // Asked as late as this: from here on an older plugin would take it for a worker that is gone.
      const stopped = bookkeeping.stopPluginsWithoutCloud(hub);
      if (!stopped.ok) return stopped;
      if (stopped.value && worker.run !== undefined) keepUnsaid(hub, worker.run, RESTART_THEM);
      return claimForWorker({ hub, root, deps }, worker);
    },
    async publish(worker) {
      const result = publishPhase({ crews, root, deps }, worker, selected.get(worker.id));
      if (!result.ok) return result;
      prepared.set(worker.id, result.value);
      return { ok: true, value: result.value.head };
    },
    async brief(worker, instructions) {
      const { cwd = root, title } = worker;
      const text = briefFor(cwd, deps, worker, { notes: toldTo(worker).notes, instructions }, prepared.get(worker.id));
      return text.ok ? { ok: true, value: { cwd: mainFolder(worker) ?? root, title, prompt: text.value } } : text;
    },
    async cut(worker, { branch, base }) {
      const { cwd = root, id, branch: lane } = worker;
      const start = prepared.get(id), git = gitAt(cwd, deps.runner);
      if (!start || start.head !== base || start.branch !== lane) return refuse("the prepared cloud branch changed");
      const current = cloudLane(root, deps, worker, publishedPlansNow(root, deps, deps.now()));
      if (!current.ok) return current;
      if (current.value !== start.shared) return refuse("the shared branch changed during cloud launch");
      const ref = `refs/heads/${branch}`, made = leasePush(git, ref, "", `${base}:${ref}`);
      if (made.kind !== "pushed") return refuse(`${branch} could not be made on origin${made.kind !== "refused" ? ` (${made.reason})` : ""}`);
      const retry = worker.cloud?.retryOf;
      const old = retry && crews.store.read().workers.find(row => row.id === retry)?.cloud;
      if (retry && !old) return refuse("the previous cloud assignment is missing");
      const reason = changedRefs(git, new Map(start.refs).set(ref, base), old ? "refs/heads/" + old.branch : undefined) ?? changedCheckout(git, lane, base) ?? unseenInCloud(cwd, deps.runner)
        ?? dispatchProblem({ root, deps, crews }, worker, publishedPlansNow(root, deps, deps.now()), selected.get(id));
      return reason ? refuse(reason) : { ok: true, value: undefined };
    },
  };
}

type Briefed = Pick<Worker, "spec" | "target" | "branch" | "cloud"> & Partial<Pick<Worker, "host">>;

// Also asked before anything is taken, to hear whether it refuses.
export function briefFor(tree: string, deps: CrewDeps, { spec, target, branch = "", cloud, host = "claude" }: Briefed, said: Pick<CloudAssignment, "notes" | "instructions">, prepared?: Prepared): Result<string> {
  const folder = resolveSpec(tree, spec), source = readPlansAt(tree, deps, deps.now());
  const plans = source.published ?? source;
  if (typeof folder === "string") return refuse(folder);
  const file = plans.joined(spec)?.phases.find(p => p.id === target)?.file;
  const base = cloud?.base;
  const text = base && file ? committedText(gitAt(folder.dir, deps.runner), base, file) : undefined;
  if (text && (!text.ok || !text.value)) return refuse(`the text of phase ${target} can't be read at ${base}`);
  const state = plans.state(folder, text ? path => path === file ? text.value : docsOf(folder).read(path) : undefined);
  const phase = state.phases.find(({ id }) => id === target);
  const found = cloudLane(tree, deps, { spec, target, branch }, plans);
  if (!found.ok) return found;
  const lane = found.value;
  if (prepared && lane !== prepared.shared) return refuse("the shared branch changed during cloud launch");
  const sharedBranch = lane ?? defaultBranch(tree, deps.runner);
  if (!phase || !sharedBranch) return refuse(phase ? "nobody can tell the default branch" : `phase ${target} is not in ${spec}`);
  return cloudBrief(tree, { provider: deps.hosts[cloudKey(host)].instructions, state, phase, assignment: { branch: cloud?.branch ?? "", phaseBranch: branch, sharedBranch,
    ...(base && { base }), ...(lane && { preparedLane: true }), ...said } });
}
