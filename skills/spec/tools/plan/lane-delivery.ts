import { systemClaimsHere } from "../context/claims-here";
import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH, defaultBranch, type Runner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import { branchOf, laneOf } from "../pr/groups";
import { loadSpecLayout } from "../pr/load-layout";
import { mergeLane, pushLane, type LaneMerge, type LanePush, type LaneRef } from "../publish/merge-back";
import { publishDocs } from "../publish/publish";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import type { PhaseDeps } from "./phase-writer";
import { pushGate } from "./push-gate";
import { readLocalPlans, type PlanSource } from "./read-plans";
import { pushRecorder, type PushRecorder } from "./record-push";
import { recordWorld } from "./record-send";
import { phaseDocDone } from "./state-source";

// How a lane's work gets to the spec's shared branch, for the command and for the crew.

export interface Lane extends LaneRef { group: string }

// `shipsAlone`: this branch gets to main by a PR of its own, so there is nothing to merge back to.
export type NoLane = { ok: false; reason: string; shipsAlone?: true };
export type OnLane<T> = { ok: true; lane: Lane; value: T } | NoLane;

export function bringIntoLane(folder: string, spec: string, deps: PhaseDeps): OnLane<LaneMerge> {
  const lane = laneIn(folder, deps.runner, spec, deps.now());
  return lane.ok ? { ...lane, value: mergeLane(gitAt(folder, deps.runner), lane.lane) } : lane;
}

export async function bringLaneBack(folder: string, spec: string, deps: PhaseDeps): Promise<OnLane<LanePush>> {
  const found = laneIn(folder, deps.runner, spec, deps.now());
  if (!found.ok) return found;
  const { lane } = found, git = gitAt(folder, deps.runner);
  const gate = pushGate(folder, deps, { runsHooks: false });
  const publish = loadSettings(folder, deps.runner).docs === "main"
    ? (source: string) => publishDocs(git, { defaultBranch: lane.defaultBranch, spec, source }, () => gate(lane.specBranch, undefined)) : undefined;
  const recorder = laneRecorder(folder, lane, deps);
  const value = pushLane(git, lane, gate, publish, recorder?.watch);
  await recorder?.send();
  return { ok: true, lane, value };
}

// The phase is the one claimed in this folder. Without exactly one claim the entry names the lane alone.
function laneRecorder(folder: string, { spec, group }: Lane, deps: PhaseDeps): PushRecorder | undefined {
  const plan = readLocalPlans(folder, deps, deps.now()).joined(spec);
  const cut = plan?.spec.specBranch;
  if (!cut) return undefined;
  const claimed = systemClaimsHere(folder).filter((claim) => claim.spec === spec && plan.phases.some(({ id }) => id === claim.phase));
  const phase = claimed.length === 1 ? claimed[0]?.phase : undefined;
  return pushRecorder(recordWorld(folder, deps), { spec, cutFrom: cut.cutFrom, by: { lane: group, ...(phase ? { phase } : {}) } });
}

// The branch open in this folder must be a lane of the plan as the record holds it.
function laneIn(folder: string, runner: Runner, spec: string, now: Date): { ok: true; lane: Lane } | NoLane {
  const main = defaultBranch(folder, runner);
  if (!main) return { ok: false, reason: NO_DEFAULT_BRANCH };
  const layout = loadSpecLayout(folder, runner, spec, { from: loadSettings(folder, runner).board.record ? "origin" : "clone", now });
  if (!layout || layout.mode !== "spec-branch") return noSpecBranch(readLocalPlans(folder, { runner }, now), spec);
  const head = gitAt(folder, runner).out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.value : "a detached HEAD";
  const group = laneOf(layout, branch);
  if (group !== undefined) return { ok: true, lane: { spec, group, branch, specBranch: branchOf(layout, DEFAULT_PR_GROUP), defaultBranch: main } };
  const shipsAlone = [...layout.groups.values()].some((each) => each.branch === branch && each.shipsAlone);
  return { ok: false, reason: `${branch} is not a lane of ${spec}; push your phase from your lane's tree`, ...(shipsAlone && { shipsAlone }) };
}

// Recording the final PR's merge ends the shared branch, and the crew cuts the next one a moment later.
function noSpecBranch(plans: PlanSource, spec: string): NoLane {
  const shipped = plans.prs(spec)?.find((doc) => doc.group === DEFAULT_PR_GROUP);
  const plan = plans.joined(spec);
  const open = plan?.phases.some((phase) => phase.code && phase.pr && !phase.retired && !phaseDocDone(phase));
  if (shipped?.state !== "merged" || !open) return { ok: false, reason: `${spec} has no spec branch`, shipsAlone: true };
  return { ok: false, reason: `PR #${shipped.number} merged and the next shared branch isn't cut yet. Your work is safe on this lane: commit it and run this again after the overseer's crew continue` };
}
