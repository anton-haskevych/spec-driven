import { unhostedCrew, type LocalCrewOrigin } from "../crew/local-origin";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { matchingMirror } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { prClaimGroup } from "../claims/pr-claim";
import { claimRef } from "../claims/remote-payload";
import { gatherCloseFacts, type CloseScope } from "../close/gather";
import { closeVerdict } from "../close/verdict";
import { NETWORK } from "../core/remote-push";
import { laneOf } from "../pr/groups";
import { ghClient } from "../pr/gh";
import { cleanHandoff, handoffScope } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { workerRoster } from "../workspaces/worker-roster";
import { sameSession } from "../runtime/identity";
import { sessionDocPath } from "../sessions/session-doc";
import { closeScope } from "./close-check";
import { onlySessionDeleted, registration, type HandoffContext, type HandoffRecovery } from "./handoff-recovery";

export interface PublishedHandoff extends HandoffRecovery {
  lane?: { group: string; specBranch: string };
  crewOrigin?: LocalCrewOrigin;
}

export const keep = { ok: false, reason: "Keep the checkout and slot. Reconcile the original publication, owner and release attempt." } as const;

export function available(ctx: HandoffContext, inputs: RuntimeBoardInputs, scope: CloseScope,
  helpers: readonly import("../workspaces/worker-roster").ReviewedHelper[] = []) {
  const { dir, request, claims } = ctx;
  const { snapshot, documents, remoteDocuments, worktrees, plans, base } = inputs;
  if (plans.pending || base.branch !== scope.defaultBranch || snapshot.coverage.some(c => c.state !== "complete")
    || !remoteDocuments || worktrees.filter(tree => tree.branch === scope.branch).length !== 1) return false;
  if (!workerRoster(dir, claims.own, snapshot, helpers)) return false;
  const group = laneOf(scope.layout, scope.branch);
  const phases = group && scope.layout.groups.get(group)?.phases;
  return ![...documents, ...remoteDocuments.map(row => row.document)].some(({ claim }) => {
    if (claim.spec === request.spec && claim.phase === request.phase) return false;
    return claim.branch === scope.branch || claim.workspace === dir || (group && claim.spec === request.spec &&
      (prClaimGroup(claim.phase)?.toLowerCase() === group.toLowerCase() || phases && phases.some(p => p.id === claim.phase)));
  });
}

function scopeFor(ctx: HandoffContext, proof: PublishedHandoff) {
  const { git, dir, request, claims } = ctx;
  const now = new Date(claims.now());
  if (!proof.lane) {
    const ordinary = handoffScope(git, dir, request, now);
    if (ordinary.ok) return ordinary.value;
    return;
  }
  const { group, specBranch } = proof.lane;
  const scope = closeScope(dir, { spec: request.spec, json: true, also: [] }, { git, runner: claims.runner, now });
  if (typeof scope === "string" || "code" in scope || scope.lane?.specBranch !== specBranch
    || laneOf(scope.layout, scope.branch) !== group || scope.docs !== request.docs || scope.defaultBranch !== request.defaultBranch
    || scope.branch !== request.expected.local?.claim.branch) return;
  const phase = scope.layout.groups.get(group)?.phases.find(row => row.id === request.phase);
  if (phase?.entry && phase.done) return scope;
}

export function inspectClose(ctx: HandoffContext, proof: PublishedHandoff, board: string | null) {
  const { git, dir, claims, request } = ctx;
  const { local, remote } = request.expected;
  if (!local || !remote || !matchingMirror(local, remote, claims.holder)
    || !sameSession(local.claim.ref, claims.own) || local.claim.workspace !== dir || !cleanHandoff(git, request).ok) return;
  const scope = scopeFor(ctx, proof);
  if (!scope) return;
  const stamp = registration(ctx, proof.board);
  if (!stamp.ok || stamp.value.board !== board || stamp.value.registered !== (board !== null && board === proof.board)) return;
  const localLane = proof.crewOrigin && proof.lane?.specBranch;
  if (proof.crewOrigin && (!localLane || proof.crewOrigin.spec !== request.spec || !unhostedCrew(dir, proof.crewOrigin, claims.runner))) return;
  const verdict = closeVerdict(gatherCloseFacts({ git, gh: ghClient(dir, claims.runner), localLane }, scope));
  if (localLane && verdict.kind === "main") return { scope, verdict: { kind: "unopened", branch: localLane, opensAfter: [] as string[] } as const };
  if (verdict.kind !== "blocked") return { scope, verdict };
}

export function exactRefs(ctx: HandoffContext, proof: PublishedHandoff, scope: CloseScope, ended?: string | null) {
  const { git, request } = ctx;
  const { defaultBranch, branch } = scope;
  const ref = claimRef(request.spec, request.phase);
  const feature = "refs/heads/" + branch;
  const spec = proof.lane && "refs/heads/" + proof.lane.specBranch;
  const board = ended === undefined ? proof.board : ended;
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", feature, ref, RECORD_REF, ...(spec ? [spec] : [])], NETWORK);
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", proof.main + "\tHEAD", request.head + "\t" + feature];
  if (spec) expected.push(request.head + "\t" + spec);
  if (board) expected.push(board + "\t" + RECORD_REF);
  if (ended === undefined) expected.push(request.expected.remote?.sha + "\t" + ref);
  const origin = claimOriginKey(git);
  const pending = scope.readBoard();
  return !listed.code && !listed.stderr && isDeepStrictEqual(listed.stdout.trim().split("\n").sort(), expected.sort())
    && origin.ok && origin.value === request.expected.originKey && pending.ok && !pending.value
    && git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 1 && cleanHandoff(git, request).ok;
}

export function preparedEnd(ctx: HandoffContext, before: string | null, child?: string | null) {
  if (before === null) return child ? undefined : null;
  const { git, claims } = ctx;
  const path = sessionDocPath(claims.own);
  if (child === undefined) {
    const result = gitRecordPort(git)?.commit({ kind: "at", sha: before }, [{ path, text: undefined }], "record: session ended");
    if (!result?.ok) return;
    child = result.value;
  }
  if (!child) return;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", child, "--"]);
  if (parent.ok && parent.value === before && onlySessionDeleted(git, before, child, path)) return child;
}
