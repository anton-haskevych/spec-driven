import { AsyncLocalStorage } from "node:async_hooks";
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
import { parseJson } from "../core/json";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { ghClient } from "../pr/gh";
import { cleanHandoff, handoffScope, preparePublication, sendPublication, type HandoffRequest } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { sameSession } from "../runtime/identity";
import { withInterruptedPublication, withPublicationLease, withWorkspaceLease, type SealPublication, type VerifyLease } from "../workspaces/coordination";
import { publicationIntent, releaseWithIntent, rememberHandoff } from "./handoff-intent";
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

type Rejection = (intent: NonNullable<ReturnType<typeof publicationIntent>>) => void;
const nativeApproval = new AsyncLocalStorage<{ approval: string; rejected?: Rejection }>();

export function withNativePublication<T>(approval: string, run: () => Promise<T>, rejected?: Rejection) {
  return nativeApproval.run({ approval, rejected }, run);
}

function publicationEvidence(generation: string, request: HandoffRequest, approval: string) {
  return JSON.stringify([generation, request, approval]);
}

export function claimDeps(deps: OwnershipDeps, verify: VerifyLease, request: HandoffRequest): ManagedClaimDeps {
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

export async function verifyClaim({ dir, request, claims }: Context): Promise<Result<true>> {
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

export function verifyRefs(context: Context, scope: CloseScope, main: string, boardTip: string | null,
  stage: "publish" | "acknowledge" | "original" | "release" | "end"): Result<true> {
  const { request, git, claims } = context;
  const { defaultBranch, branch } = scope;
  const claim = claimRef(request.spec, request.phase);
  const ref = stage === "publish" ? claim : "refs/heads/" + branch;
  const sha = stage === "publish" ? request.expected.remote?.sha : stage === "original" ? request.approvedHeads?.branch : request.head;
  const observing = stage === "acknowledge" || stage === "original";
  const alsoClaim = stage === "end" || observing;
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", ref, RECORD_REF, ...(alsoClaim ? [claim] : [])], NETWORK);
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD", sha + "\t" + ref];
  if (observing) expected.push(request.expected.remote?.sha + "\t" + claim);
  if (boardTip) expected.push(boardTip + "\t" + RECORD_REF);
  if (listed.code || (observing && listed.stderr)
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

function confirmedJoinedNote({ git, request, claims }: Context, board: string | null) {
  const { plan, approvedHeads, spec, phase, note } = request;
  if (plan.kind !== "joined" || !note || !board || !validClaimSha(board) || plan.recordHead !== board
    || approvedHeads?.board !== board || approvedHeads.branch === request.head) return false;
  const blob = git.run(["--no-replace-objects", "cat-file", "blob", board + ":" + phaseDocPath(spec, phase)]);
  if (blob.code || blob.stderr) return false;
  const row = readPhaseDoc(parseJson(blob.stdout)).doc;
  return row?.id === phase && row.handoff?.note === note && row.handoff.by === claims.own.id
    && isDeepStrictEqual(row.handoff.actor, { ref: claims.own, host: claims.holder.host });
}

async function publishAndRelease(context: Context, generation?: string, seal?: SealPublication): Promise<Result<Released>> {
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
  const { approval, rejected } = nativeApproval.getStore() ?? {};
  if (approval && request.approvedHeads && request.plan.kind === "files"
    && (claims.own.source.runtime === "claude" || (publish && request.docs === "main"))) {
    if (!generation || !seal || main !== request.approvedHeads.main) return { ok: false, reason: "publication scope changed" };
    const saved = rememberHandoff(context, generation);
    if (!saved.ok || (claims.own.source.runtime === "codex" && (!publish || !seal(publish, publicationEvidence(generation, request, approval))))
      || !saved.value().ok || !claims.verifyLease().ok)
      return { ok: false, reason: "cannot preserve this publication attempt" };
  }
  const sent = sendPublication(git, scope.value, request.head, prepared.value, request.approvedHeads, request.plan);
  if (!sent.ok) {
    if (sent.declined && rejected && approval && generation
      && (claims.own.source.runtime === "codex" || (claims.own.source.runtime === "claude"
        && (request.plan.kind === "joined" || request.docs === "branch")))
      && verifyRefs(context, scope.value, main, stamp.value.board, "original").ok) {
      const eligible = request.plan.kind === "joined"
        ? request.docs === "main" && !publish && stamp.value.registered && confirmedJoinedNote(context, stamp.value.board)
        : request.docs === "branch" ? !publish && !stamp.value.registered && stamp.value.board === null : !!publish;
      if (!eligible || (!publish && !rememberHandoff(context, generation).ok)) return sent;
      const intent = publicationIntent(dir, { generation, spec: request.spec, phase: request.phase }, claims);
      if (intent && isDeepStrictEqual(intent.request, request) && claims.verifyLease().ok) rejected(intent);
    }
    if (!sent.unacknowledged || !generation || !request.approvedHeads || request.docs !== "main") return sent;
    if (!publish && (!scope.value.board || !stamp.value.registered || !claims.verifyLease().ok)) return sent;
    const held = await verifyClaim(context);
    if (!held.ok) return held;
    const latest = registration(context);
    if (!latest.ok || !isDeepStrictEqual(latest.value, stamp.value) || (scope.value.board && !latest.value.registered)) return sent;
    if (!publish && !confirmedJoinedNote(context, latest.value.board)) return sent;
    const landed = verifyRefs(context, scope.value, publish ?? main, latest.value.board, "acknowledge");
    if (!landed.ok) return landed;
  }
  return closeAndRelease(context, publish ?? main, stamp.value.board, generation);
}

export async function managedHandoff(dir: string, input: HandoffRequest, deps: HandoffDeps): Promise<HandoffResult> {
  try {
    const request = structuredClone(input);
    const { generation } = deps;
    const result = await withPublicationLease(dir, deps.runner, (verify, seal) =>
      publishAndRelease({ dir, request, git: gitAt(dir, deps.runner), claims: claimDeps(deps, verify, request) }, generation, seal));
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

async function withPublishedBranch<T>(dir: string, generation: string, input: HandoffRequest, deps: OwnershipDeps,
  authorize: () => Promise<boolean>, run: (context: Context, main: string) => Promise<Result<T>>): Promise<Result<T>> {
  const request = structuredClone(input);
  const { approvedHeads, expected, head } = request;
  const uncertain = { ok: false, reason: "Preserve the reservation. Verify the approved branch publication and its original reply." } as const;
  if (!generation || deps.own.source.runtime !== "codex" || request.docs !== "branch" || request.plan.kind !== "files"
    || !request.note || !approvedHeads || approvedHeads.board !== null || !validClaimSha(approvedHeads.main)
    || !validClaimSha(approvedHeads.branch) || !validClaimSha(head) || head === approvedHeads.branch
    || !expected.local || !expected.remote) return uncertain;
  return withWorkspaceLease<T>(dir, deps.runner, async verify => {
    const claims = claimDeps(deps, verify, request);
    const git = gitAt(dir, deps.runner);
    const context = { dir, git, claims, request };
    if (!claims.verifyLease().ok || !(await verifyClaim(context)).ok) return uncertain;
    const scope = handoffScope(git, dir, request, new Date(claims.now()));
    const current = registration(context);
    if (!scope.ok || !current.ok || current.value.registered || current.value.board !== null
      || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", approvedHeads.branch, head]).ok
      || !await authorize() || !verifyRefs(context, scope.value, approvedHeads.main, null, "acknowledge").ok) return uncertain;
    return run(context, approvedHeads.main);
  });
}

export function inspectPublishedBranch(dir: string, generation: string, input: HandoffRequest, deps: OwnershipDeps,
  authorize: () => Promise<boolean>) {
  return withPublishedBranch<true>(dir, generation, input, deps, authorize, async () => ({ ok: true, value: true }));
}

export async function finishPublishedBranch(dir: string, generation: string, input: HandoffRequest, deps: OwnershipDeps,
  authorize: () => Promise<boolean>): Promise<Result<Closed>> {
  const released = await withPublishedBranch(dir, generation, input, deps, authorize,
    (context, main) => closeAndRelease(context, main, null, generation));
  return released.ok ? finishHandoff(dir, released.value.recovery, deps) : released;
}

export async function resumePublishedHandoff(dir: string, target: { spec: string; phase: string; generation: string },
  deps: OwnershipDeps, approval: string, authorize: (request: HandoffRequest, publish: string) => Promise<boolean>): Promise<Result<Closed>> {
  const uncertain = { ok: false, reason: "Publication cannot be confirmed. Preserve the reservation and inspect origin before proceeding." } as const;
  const intent = publicationIntent(dir, target, deps);
  if (!intent || !approval) return uncertain;
  const { request } = intent;
  const { approvedHeads } = request;
  if (!approvedHeads || request.docs !== "main" || request.plan.kind !== "files" || !validClaimSha(approvedHeads.main)
    || !validClaimSha(approvedHeads.branch) || request.head === approvedHeads.branch) return uncertain;
  const evidence = publicationEvidence(target.generation, request, approval);
  const released = await withInterruptedPublication<Released>(dir, deps.runner, evidence, async (lease, publish) => {
    const verify = () => lease().ok && publicationIntent(dir, target, deps)?.text === intent.text ? lease() : uncertain;
    const claims = claimDeps(deps, verify, request);
    if (!claims.verifyLease().ok || !await authorize(structuredClone(request), publish)) return uncertain;
    const git = gitAt(dir, deps.runner);
    const context = { dir, request, claims, git };
    const held = await verifyClaim(context);
    if (!held.ok) return held;
    const scope = handoffScope(git, dir, request, new Date(claims.now()));
    const stamp = registration(context);
    if (!scope.ok || !stamp.ok || stamp.value.board !== approvedHeads.board || (scope.value.board && !stamp.value.registered))
      return uncertain;
    if (verifyRefs(context, scope.value, approvedHeads.main, stamp.value.board, "original").ok)
      return { ok: false, reason: "Both published refs still have their original tips. Keep the reservation. Nothing was resent." };
    if (!verifyRefs(context, scope.value, publish, stamp.value.board, "acknowledge").ok || !verify().ok) return uncertain;
    return closeAndRelease(context, publish, stamp.value.board, target.generation);
  });
  if (!released.ok) return released;
  return finishHandoff(dir, released.value.recovery, deps);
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
