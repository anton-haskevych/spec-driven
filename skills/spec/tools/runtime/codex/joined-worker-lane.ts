import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { rememberHandoff } from "../../commands/handoff-intent";
import { claimDeps, type HandoffRequest, verifyClaim } from "../../commands/managed-handoff";
import { previewOwnership } from "../../commands/managed-ownership";
import { keep } from "../../commands/release-check";
import type { WorkerStep } from "../../commands/worker-step";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { preparePublication } from "../../publish/managed-handoff";
import { prepareManagedLane, sendManagedLane, type LaneRequest } from "../../publish/managed-lane";
import { laneScope } from "../../publish/managed-lane-scope";
import { laneTips, pushLaneTips } from "../../publish/managed-lane-git";
import { laneAttemptFile } from "../../publish/managed-lane-attempt";
import type { LaneCommands } from "../../publish/managed-lane-checks";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { readPreparation, savePreparation, scopedDecision } from "./lane-receipt";
import { hash } from "./lane-request";
import { readEntry } from "./managed-entry-intent";

function preparation(marker: string, handle: WorkerHandle) {
  return readPreparation(marker + ".base", hash(handle), handle.reservation.target.spec);
}

// Only the merge prepared under the original mirrored claim may precede
// the worker's own linear history.
export function workerBase(marker: string, handle: WorkerHandle, start: string) {
  if (readEntry(marker + ".base.scope") === undefined) return start;
  const saved = preparation(marker, handle);
  if (saved?.request.head === start && saved.request.phase === handle.reservation.target.id
    && saved.request.expected.local?.claim.workspace === handle.reservation.cwd && saved.intact()) return saved.review.candidate;
}

export const prepareWorkerLane: WorkerStep["prepareLane"] = async (step, group, recordHead) => {
  const { handle, ownership, cwd, start, base, branch, marker } = step;
  const { spec, id: phase } = handle.reservation.target;
  const claim = await previewOwnership(cwd, { action: "release", spec, phase }, ownership);
  if (!claim.ok) return claim;
  const request: LaneRequest = { spec, phase, group, expected: claim.value, head: start, recordHead,
    defaultBranch: base.branch, docs: "main", mergeDate: new Date().toISOString() };
  const prepared = await prepareManagedLane(cwd, request, ownership, async review =>
    review.branch === branch && review.tips.main === base.head && (review.tips.lane === start || review.tips.lane === null)
    && await step.active() && step.current() && savePreparation({ file: marker + ".base" }, hash(handle), request, review));
  if (!prepared.ok) return prepared;
  if (workerBase(marker, handle, start) !== prepared.value.request.head) return keep;
  return { ok: true, value: "Claim taken and lane prepared at " + prepared.value.request.head };
};

export const publishLaneProgress: WorkerStep["laneProgress"] = (step, request, reserve) => {
  const { marker, handle, git, cwd, head, tip } = step;
  const initial = preparation(marker, handle);
  if (!initial || !isDeepStrictEqual(initial.request.expected, request.expected) || head === initial.review.candidate) return keep;
  const lane = { ...initial.request, head, recordHead: tip };
  const scope = laneScope(git, cwd, lane, new Date());
  if (!scope.ok) return scope;
  const read = laneTips(git, scope.value, lane);
  if (!read.ok || !isDeepStrictEqual(read.value, initial.review.tips) || !initial.intact() || !reserve()) return keep;
  return pushLaneTips(git, scope.value, read.value, { ...read.value, lane: head });
};

async function recordPublication(step: WorkerStep, request: HandoffRequest, current: () => boolean) {
  const { cwd, git, ownership, marker, handle } = step;
  return withWorkspaceLease(cwd, ownership.runner, async verify => {
    const claims = claimDeps(ownership, verify, request);
    const ctx = { git, dir: cwd, claims, request };
    if (!(await verifyClaim(ctx)).ok || !await step.active() || !step.current() || !current()) return keep;
    const saved = rememberHandoff(ctx, step.generation);
    if (!saved.ok || !saved.value().ok || !claims.verifyLease().ok) return keep;
    const file = marker + ".publication";
    const text = JSON.stringify({ handle, request });
    return (createExclusive(file, text, crypto.randomUUID()) || readEntry(file) === text) && current() ? verify() : keep;
  });
}

export function publishWorkerLane(commands?: LaneCommands): WorkerStep["publishLane"] {
  return async (step, group, request) => {
    const { cwd, ownership, handle, branch, marker, head, tip } = step;
    const initial = preparation(marker, handle);
    if (!initial || !commands?.size || initial.request.group !== group || initial.request.head !== step.start
      || head === initial.review.candidate || !isDeepStrictEqual(initial.request.expected, request.expected)) return keep;
    const dispatch = handle.reservation.launchKey;
    const manual = laneAttemptFile(handle.reservation.repository, branch);
    if (["", ".scope", ".sending", ".retry"].some(ext => readEntry(manual + ext) !== undefined)) return keep;
    const file = laneAttemptFile(handle.reservation.repository, branch, dispatch);
    const identity = hash([handle, initial.pin, request, [...commands]]);
    const lane = { ...initial.request, head, recordHead: tip };
    const intact = () => initial.intact() && step.current();
    if (readEntry(file + ".scope") === undefined) {
      if (readEntry(file) !== undefined || readEntry(file + ".sending") !== undefined) return keep;
      const prepared = await prepareManagedLane(cwd, lane, { ...ownership, helpers: step.helpers }, async review =>
        review.candidate === head && review.branch === branch && review.specBranch === initial.review.specBranch
        && review.tips.spec === initial.review.tips.spec && review.tips.main === step.base.head && review.tips.lane === head
        && await step.active() && intact() && savePreparation({ file }, identity, lane, review));
      if (!prepared.ok) return prepared;
    }
    const receipt = readPreparation(file, identity, request.spec);
    if (!receipt || !isDeepStrictEqual(receipt.request, lane) || !intact()) return keep;
    const current = () => intact() && receipt.intact();
    const decision = scopedDecision(receipt, async () => await step.active() && current(), false);
    const sent = await sendManagedLane(cwd, receipt.prepared, {
      ...ownership, helpers: step.helpers, decision: { ...decision, dispatch }, commands, preparePublication,
      verifyWriter: verify => current() ? ownership.verifyWriter(verify) : keep,
    });
    if (!sent.ok) return sent;
    if (sent.value.kind === "question" || sent.value.tips.main !== step.base.head || sent.value.tips.spec !== head
      || sent.value.tips.lane !== head || !(await recordPublication(step, request, current)).ok) return keep;
    return { ok: true, value: { request, board: tip, main: step.base.head, lane: { group, specBranch: receipt.review.specBranch } } };
  };
}
