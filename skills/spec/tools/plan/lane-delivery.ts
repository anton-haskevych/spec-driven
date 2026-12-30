import { systemClaimsHere } from "../context/claims-here";
import { gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { loadSettings } from "../playbook/settings";
import { branchOf, laneOf } from "../pr/groups";
import { layoutIn } from "../pr/load-layout";
import { mergeLane, pushLane, type LaneMerge, type LanePush, type LaneRef } from "../publish/merge-back";
import { awaitDestination } from "../publish/destination-turn";
import { publishDocs } from "../publish/publish";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import type { PhaseDeps } from "./phase-writer";
import { pushGate } from "./push-gate";
import { sourceProblem, publishedPlansNow, type PlanSource } from "./read-plans";
import { pushRecorder, type PushRecorder } from "./record-push";
import { recordWorld } from "./record-send";
import { previousDelivery } from "./previous-delivery";

// How a lane's work gets to the spec's shared branch, for the command and for the crew.

export interface Lane extends LaneRef { group: string }

// `shipsAlone`: this branch gets to main by a PR of its own, so there is nothing to merge back to.
export type NoLane = { ok: false; reason: string; shipsAlone?: true };
export type OnLane<T> = { ok: true; lane: Lane; value: T } | NoLane;

export function bringIntoLane(folder: string, spec: string, deps: PhaseDeps): OnLane<LaneMerge> {
  const lane = laneIn(folder, deps, spec);
  return lane.ok ? { ok: true, lane: lane.lane, value: mergeLane(gitAt(folder, deps.runner), lane.lane) } : lane;
}

export async function bringLaneBack(folder: string, spec: string, deps: PhaseDeps, owns?: () => boolean): Promise<OnLane<LanePush>> {
  const found = laneIn(folder, deps, spec);
  if (!found.ok) return found;
  const { lane } = found, git = gitAt(folder, deps.runner);
  const check = pushGate(folder, deps, { runsHooks: false });
  const gate: typeof check = (branch, head) => owns && !owns() ? { reason: "the cloud assignment changed" } : check(branch, head);
  const publish = loadSettings(folder, deps.runner).docs === "main"
    ? (source: string) => publishDocs(git, { defaultBranch: lane.defaultBranch, spec, source }, () => gate(lane.specBranch, undefined)) : undefined;
  const recorder = laneRecorder(folder, lane, deps, found.plans);
  const turn = await awaitDestination(git, lane.specBranch);
  let value: LanePush;
  try {
    turn.check();
    if (owns && !owns()) return { ok: false, reason: "the cloud assignment changed" };
    value = pushLane(git, lane, (branch, head) => {
      turn.check();
      return gate(branch, head);
    }, publish, recorder?.watch);
  } finally { turn.release(); }
  await recorder?.send();
  return { ok: true, lane, value };
}

// The phase is the one claimed in this folder. Without exactly one claim the entry names the lane alone.
function laneRecorder(folder: string, { spec, group }: Lane, deps: PhaseDeps, plans: PlanSource): PushRecorder | undefined {
  const plan = plans.joined(spec);
  const cut = plan?.spec.specBranch;
  if (!cut) return undefined;
  const claimed = systemClaimsHere(folder).filter((claim) => claim.spec === spec && plan.phases.some(({ id }) => id === claim.phase));
  const phase = claimed.length === 1 ? claimed[0]?.phase : undefined;
  return pushRecorder(recordWorld(folder, deps), { spec, cutFrom: cut.cutFrom, by: { lane: group, ...(phase ? { phase } : {}) } });
}

// The branch open in this folder must be a lane of the plan as the record holds it.
function laneIn(folder: string, deps: PhaseDeps, spec: string): { ok: true; lane: Lane; plans: PlanSource } | NoLane {
  const { runner } = deps;
  const main = defaultBranch(folder, runner);
  if (!main) return { ok: false, reason: NO_DEFAULT_BRANCH };
  const plans = publishedPlansNow(folder, deps, deps.now());
  const problem = sourceProblem(folder, plans, spec);
  if (problem) return { ok: false, reason: problem };
  if (plans.record.kind === "read" && !plans.record.live && loadSettings(folder, runner).board.record)
    return { ok: false, reason: "cannot confirm the shared layout on origin" };
  const layout = layoutIn(plans, folder, spec);
  const git = gitAt(folder, runner);
  const head = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.value : "a detached HEAD";
  if (!layout || layout.mode !== "spec-branch") {
    const { gap } = previousDelivery(git, plans, spec);
    const group = [...layout?.groups ?? []].find(([, lane]) => lane.branch === branch)?.[0];
    if (gap && (!group || gap.groups.has(group))) {
      const reason = gap.verifiedLayout ? "the next shared branch isn't cut yet" : "the previous layout is unverified";
      return { ok: false, reason: `PR #${gap.number} merged and ${reason}. Your work is safe on this lane: commit it and run this again after the overseer's crew continue` };
    }
    return { ok: false, reason: `${spec} has no spec branch`, shipsAlone: true };
  }
  const group = laneOf(layout, branch);
  if (group !== undefined) return { ok: true, plans, lane: { spec, group, branch, specBranch: branchOf(layout, DEFAULT_PR_GROUP), defaultBranch: main } };
  const shipsAlone = [...layout.groups.values()].some((each) => each.branch === branch && each.shipsAlone);
  return { ok: false, reason: `${branch} is not a lane of ${spec}; push your phase from your lane's tree`, ...(shipsAlone && { shipsAlone }) };
}
