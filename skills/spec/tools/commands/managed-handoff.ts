import { isDeepStrictEqual } from "node:util";
import { readRelease, recoverRelease } from "../claims/release-recovery";
import { previewClaim, type ManagedClaimDeps } from "../claims/managed";
import { matchingMirror } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { claimRef, sameHolder } from "../claims/remote-payload";
import { gatherCloseFacts, type CloseScope } from "../close/gather";
import { closeVerdict, type CloseVerdict } from "../close/verdict";
import { gitAt } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { ghClient } from "../pr/gh";
import { cleanHandoff, handoffScope, preparePublication, sendPublication, type HandoffRequest } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { sameSession } from "../runtime/identity";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { releaseWithIntent } from "./handoff-intent";
import { endRegistration, registration, verifyLocalRelease, type HandoffContext as Context, type HandoffRecovery } from "./handoff-recovery";
import type { OwnershipDeps } from "./managed-ownership";

export type { HandoffRequest, HandoffRecovery };

export interface HandoffDeps extends OwnershipDeps {
  generation?: string;
  endSession(recovery: HandoffRecovery): Promise<Result<true>>;
}

type Closed = Exclude<CloseVerdict, { kind: "blocked" }>;
type Reconciled = { kind: "registered" } | { kind: "ended"; verdict: Closed };
type Released = { verdict: Closed; recovery: HandoffRecovery };
type HandoffResult = Result<Closed> & { recovery?: HandoffRecovery };

function claimDeps(deps: OwnershipDeps, verify: VerifyLease, request: HandoffRequest): ManagedClaimDeps {
  return {
    get own() { return deps.own; },
    get holder() { return deps.holder; },
    runner: deps.runner,
    now: () => deps.now(),
    verifyLease() {
      const held = verify();
      if (!held.ok) return held;
      const writer = deps.verifyWriter(verify);
      return writer.ok ? verify() : writer;
    },
    async read() {
      const observed = await deps.read();
      if (!observed.ok) return observed;
      const { documents, remoteDocuments, currentPath, worktrees } = observed.value;
      const local = worktrees.filter((tree) => tree.path === currentPath);
      const tree = local[0];
      if (local.length !== 1 || !tree || tree.detached || tree.prunable ||
        tree.branch !== request.expected.local?.claim.branch || tree.head !== request.head) {
        return { ok: false, reason: "observed checkout no longer matches the handoff" };
      }
      const other = documents.some(({ claim }) => sameSession(claim.ref, deps.own) &&
        (claim.spec !== request.spec || claim.phase !== request.phase));
      const elsewhere = remoteDocuments?.some(({ document: { claim }, holder }) =>
        sameHolder(holder, deps.holder) && sameSession(claim.ref, deps.own) &&
        (claim.spec !== request.spec || claim.phase !== request.phase));
      if (other || elsewhere) return { ok: false, reason: "another phase is still held by this session" };
      const remote = remoteDocuments?.find(({ document: { claim } }) => claim.spec === request.spec && claim.phase === request.phase);
      if (remote && !isDeepStrictEqual(remote, request.expected.remote)) {
        return { ok: false, reason: "origin claimant changed, preserve the local mirror" };
      }
      return observed;
    },
  };
}

async function verifyClaim({ dir, request, claims }: Context): Promise<Result<true>> {
  const { spec, phase, expected } = request;
  const preview = await previewClaim(dir, { action: "release", spec, phase }, claims);
  if (!preview.ok) return preview;
  const { local, remote } = preview.value;
  if (!local || !remote || !isDeepStrictEqual(preview.value, expected) || !matchingMirror(local, remote, claims.holder) ||
    !sameSession(local.claim.ref, claims.own) || !sameHolder(remote.holder, claims.holder) || local.claim.workspace !== dir) {
    return { ok: false, reason: "handoff requires this session's exact local and origin reservation" };
  }
  return { ok: true, value: true };
}

function verifyRefs(context: Context, scope: CloseScope, main: string, boardTip: string | null,
  stage: "publish" | "acknowledge" | "release" | "end"): Result<true> {
  const { request, git, claims } = context;
  const { defaultBranch, branch } = scope;
  const claim = claimRef(request.spec, request.phase);
  const ref = stage === "publish" ? claim : "refs/heads/" + branch;
  const sha = stage === "publish" ? request.expected.remote?.sha : request.head;
  const alsoClaim = stage === "end" || stage === "acknowledge";
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", ref, RECORD_REF, ...(alsoClaim ? [claim] : [])], NETWORK);
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD", sha + "\t" + ref];
  if (stage === "acknowledge") expected.push(request.expected.remote?.sha + "\t" + claim);
  if (boardTip) expected.push(boardTip + "\t" + RECORD_REF);
  if (listed.code || (stage === "acknowledge" && listed.stderr)
    || !isDeepStrictEqual(listed.stdout.trim().split("\n").sort(), expected.sort())) {
    return { ok: false, reason: "handoff refs changed on origin, refresh before retrying" };
  }
  const board = scope.readBoard();
  if (!board.ok) return board;
  if (board.value) return { ok: false, reason: "board change #" + board.value.n + " is " + board.value.state };
  const key = claimOriginKey(git);
  if (!key.ok || !key.value || key.value !== request.expected.originKey) return { ok: false, reason: "claim origin changed" };
  const clean = cleanHandoff(git, request);
  if (!clean.ok) return clean;
  return stage === "end" ? verifyLocalRelease(context) : claims.verifyLease();
}

function checkClose(context: Context): Result<{ verdict: Closed; scope: CloseScope }> {
  const { dir, git, claims, request } = context;
  const scope = handoffScope(git, dir, request, new Date(claims.now()));
  if (!scope.ok) return scope;
  const facts = gatherCloseFacts({ git, gh: ghClient(dir, claims.runner) }, scope.value);
  const verdict = closeVerdict(facts);
  if (verdict.kind === "blocked") return { ok: false, reason: verdict.blocker.thing };
  return { ok: true, value: { verdict, scope: scope.value } };
}

async function closeAndRelease(context: Context, main: string, board: string | null, generation?: string): Promise<Result<Released>> {
  const closed = checkClose(context);
  if (!closed.ok) return closed;
  const { verdict, scope } = closed.value;
  const recovery = { request: context.request, main, board };
  const guard = () => verifyRefs(context, scope, main, board, "release");
  const released = await releaseWithIntent(context, recovery, guard, generation);
  return released.ok ? { ok: true, value: { verdict, recovery } } : released;
}

async function publishAndRelease(context: Context, generation?: string): Promise<Result<Released>> {
  const { dir, git, claims, request } = context;
  const writer = claims.verifyLease();
  if (!writer.ok) return writer;
  const owner = await verifyClaim(context);
  if (!owner.ok) return owner;
  const clean = cleanHandoff(git, request);
  if (!clean.ok) return clean;
  const scope = handoffScope(git, dir, request, new Date(claims.now()));
  if (!scope.ok) return scope;
  const prepared = preparePublication(git, scope.value);
  if (!prepared.ok) return prepared;
  const fresh = await verifyClaim(context);
  if (!fresh.ok) return fresh;
  const { main, publish } = prepared.value;
  const stamp = registration(context);
  if (!stamp.ok) return stamp;
  if (request.approvedHeads && stamp.value.board !== request.approvedHeads.board)
    return { ok: false, reason: "board changed after publication approval" };
  const ready = verifyRefs(context, scope.value, main, stamp.value.board, "publish");
  if (!ready.ok) return ready;
  const sent = sendPublication(git, scope.value, request.head, prepared.value, request.approvedHeads);
  if (!sent.ok) {
    if (!sent.unacknowledged || !generation || !request.approvedHeads || !publish || request.docs !== "main") return sent;
    const held = await verifyClaim(context);
    if (!held.ok) return held;
    const latest = registration(context);
    if (!latest.ok || !isDeepStrictEqual(latest.value, stamp.value) || (scope.value.board && !latest.value.registered)) return sent;
    const landed = verifyRefs(context, scope.value, publish, latest.value.board, "acknowledge");
    if (!landed.ok) return landed;
  }
  return closeAndRelease(context, publish ?? main, stamp.value.board, generation);
}

export async function managedHandoff(dir: string, input: HandoffRequest, deps: HandoffDeps): Promise<HandoffResult> {
  try {
    const request = structuredClone(input);
    const { generation } = deps;
    const result = await withWorkspaceLease(dir, deps.runner, (verify) =>
      publishAndRelease({ dir, request, git: gitAt(dir, deps.runner), claims: claimDeps(deps, verify, request) }, generation));
    if (!result.ok) {
      const recorded = readRelease(dir, request, deps.runner);
      return recorded.ok ? { ...result, recovery: recorded.value } : result;
    }
    const { recovery, verdict } = result.value;
    try {
      const end = await deps.endSession(structuredClone(recovery));
      if (!end.ok) return { ok: false, reason: "claim released, session end unresolved: " + end.reason, recovery };
      return { ok: true, value: verdict };
    } catch {
      return { ok: false, reason: "claim released, session end interrupted", recovery };
    }
  } catch {
    return { ok: false, reason: "handoff interrupted, reconcile publication, ownership and session before retrying" };
  }
}

async function verifyReleased({ dir, request, claims }: Context): Promise<Result<true>> {
  const { spec, phase, expected: { local, remote, originKey } } = request;
  const observed = await previewClaim(dir, { action: "release", spec, phase }, claims);
  if (!observed.ok) return observed;
  if (!local || !remote || !originKey || observed.value.originKey !== originKey || local.record.originKey !== originKey ||
    !matchingMirror(local, remote, claims.holder) || !sameSession(local.claim.ref, claims.own) || local.claim.workspace !== dir ||
    local.claim.spec !== spec || local.claim.phase !== phase || remote.document.claim.spec !== spec || remote.document.claim.phase !== phase) {
    return { ok: false, reason: "original handoff owner, target or origin changed" };
  }
  if (observed.value.local || observed.value.remote) return { ok: false, reason: "claim present after handoff" };
  return { ok: true, value: true };
}

async function inspectReleased(context: Context, recovery: HandoffRecovery) {
  const closed = checkClose(context);
  if (!closed.ok) return closed;
  const current = registration(context, recovery.board);
  if (!current.ok) return current;
  const fresh = await verifyReleased(context);
  if (!fresh.ok) return fresh;
  const { verdict, scope } = closed.value;
  const guard = () => verifyRefs(context, scope, recovery.main, current.value.board, "end");
  const safe = guard();
  return safe.ok ? { ok: true, value: { verdict, current: current.value, guard } } as const : safe;
}

async function recover(dir: string, input: HandoffRecovery, deps: OwnershipDeps, finish: boolean): Promise<Result<Reconciled>> {
  try {
    const recovery = structuredClone(input);
    const { request, main, board } = recovery;
    if (!validClaimSha(main) || (board !== null && !validClaimSha(board))) {
      return { ok: false, reason: "missing handoff publication evidence" };
    }
    const git = gitAt(dir, deps.runner);
    return await withWorkspaceLease<Reconciled>(dir, deps.runner, async (verify) => {
      const context = { git, dir, request, claims: claimDeps(deps, verify, request) };
      const writer = context.claims.verifyLease();
      if (!writer.ok) return writer;
      const released = await verifyReleased(context);
      if (!released.ok) {
        if (!finish) return released;
        const closed = checkClose(context);
        if (!closed.ok) return closed;
        const guard = () => verifyRefs(context, closed.value.scope, main, board, "release");
        const restored = await recoverRelease(dir, recovery, { ...context.claims, verifyLease: guard });
        if (!restored.ok) return released;
      }
      const clean = cleanHandoff(git, request);
      if (!clean.ok) return clean;
      const checked = await inspectReleased(context, recovery);
      if (!checked.ok) return checked;
      const { current, verdict, guard } = checked.value;
      if (!current.registered) return { ok: true, value: { kind: "ended", verdict } };
      if (!finish) return { ok: true, value: { kind: "registered" } };
      const end = endRegistration(context, current, guard);
      if (!end.ok) return end;
      const after = await inspectReleased(context, recovery);
      if (!after.ok) return after;
      if (after.value.current.registered) return { ok: false, reason: "session end not confirmed" };
      return { ok: true, value: { kind: "ended", verdict: after.value.verdict } };
    });
  } catch {
    return { ok: false, reason: "handoff recovery interrupted, reconcile before retrying" };
  }
}

export function reconcileHandoff(dir: string, input: HandoffRecovery, deps: OwnershipDeps): Promise<Result<Reconciled>> {
  return recover(dir, input, deps, false);
}

export async function finishHandoff(dir: string, input: HandoffRecovery, deps: OwnershipDeps): Promise<Result<Closed>> {
  const result = await recover(dir, input, deps, true);
  if (!result.ok) return result;
  return result.value.kind === "ended" ? { ok: true, value: result.value.verdict }
    : { ok: false, reason: "session end not confirmed" };
}
