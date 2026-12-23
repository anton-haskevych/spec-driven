import { parseArgs } from "node:util";
import { gitAt } from "../core/git";
import { defaultBranch, type Runner } from "../core/run";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { loadSettings } from "../playbook/settings";
import { branchOf, laneOf } from "../pr/groups";
import { loadSpecLayout } from "../pr/load-layout";
import { mergeLane, pushLane, type LaneRef } from "../publish/merge-back";
import { laneMergeLines, lanePushLines } from "../publish/merge-back-render";
import { publishDocs } from "../publish/publish";
import { systemClaimsHere } from "../context/claims-here";
import type { PhaseDeps } from "../plan/phase-writer";
import { readLocalPlans, type PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { pushGate } from "../plan/push-gate";
import { pushRecorder, type PushRecorder } from "../plan/record-push";
import { recordWorld } from "../plan/record-send";
import { systemPhaseDeps } from "./phase/context";
import { NO_DEFAULT_BRANCH } from "./push";

export const MERGE_BACK_USAGE = "merge-back <spec-name> [--push]";

export async function mergeBackReport(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const { runner } = deps;
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const lane = laneHere(projectDir, runner, request.spec, deps.now());
  if (typeof lane === "string") return `merge-back: ${lane}`;
  const git = gitAt(projectDir, runner);
  const settings = loadSettings(projectDir);
  if (!request.push) return laneMergeLines(lane, mergeLane(git, lane), settings.gates).join("\n");
  const publish = settings.docs === "main" ? () => publishDocs(git, { defaultBranch: lane.defaultBranch, spec: lane.spec }) : undefined;
  const recorder = laneRecorder(projectDir, lane, deps);
  const lines = lanePushLines(lane, pushLane(git, lane, pushGate(projectDir, deps), publish, recorder?.watch));
  return [...lines, await recorder?.send()].filter(Boolean).join("\n");
}

// The phase is the one claimed in this folder. Without exactly one claim the entry names the lane alone.
function laneRecorder(projectDir: string, { spec, group }: Lane, deps: PhaseDeps): PushRecorder | undefined {
  const plan = readLocalPlans(projectDir, deps, deps.now()).joined(spec);
  const cut = plan?.spec.specBranch;
  if (!cut) return undefined;
  const claimed = systemClaimsHere(projectDir).filter((claim) => claim.spec === spec && plan.phases.some(({ id }) => id === claim.phase));
  const phase = claimed.length === 1 ? claimed[0]?.phase : undefined;
  return pushRecorder(recordWorld(projectDir, deps), { spec, cutFrom: cut.cutFrom, by: { lane: group, ...(phase ? { phase } : {}) } });
}

type Lane = LaneRef & { group: string };

// The current branch must be a lane of the plan as the record holds it.
function laneHere(projectDir: string, runner: Runner, spec: string, now: Date): Lane | string {
  const main = defaultBranch(projectDir, runner);
  if (!main) return NO_DEFAULT_BRANCH;
  const layout = loadSpecLayout(projectDir, runner, spec, { fetch: loadSettings(projectDir).board.record, now });
  if (!layout || layout.mode !== "spec-branch") return noSpecBranch(readLocalPlans(projectDir, { runner }, now), spec);
  const head = gitAt(projectDir, runner).out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.value : "a detached HEAD";
  const group = laneOf(layout, branch);
  if (group === undefined) return `${branch} is not a lane of ${spec}; push your phase from your lane's tree`;
  return { spec, group, branch, specBranch: branchOf(layout, DEFAULT_PR_GROUP), defaultBranch: main };
}

// Recording the final PR's merge ends the shared branch, and the crew cuts the next one a moment later.
function noSpecBranch(plans: PlanSource, spec: string): string {
  const shipped = plans.prs(spec)?.find((doc) => doc.group === DEFAULT_PR_GROUP);
  const plan = plans.joined(spec);
  const open = plan?.phases.some((phase) => phase.code && phase.pr && !phase.retired && !phaseDocDone(phase));
  if (shipped?.state !== "merged" || !open) return `${spec} has no spec branch`;
  return `PR #${shipped.number} merged and the next shared branch isn't cut yet. Your work is safe on this lane: commit it and run this again after the overseer's crew continue`;
}

function parseRequest(args: readonly string[]): { spec: string; push: boolean } | string {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { push: { type: "boolean" } }, allowPositionals: true, strict: true });
    const [spec, ...extra] = positionals;
    return spec === undefined || extra.length > 0 ? `usage: ${MERGE_BACK_USAGE}` : { spec, push: values.push === true };
  } catch {
    return `usage: ${MERGE_BACK_USAGE}`;
  }
}
