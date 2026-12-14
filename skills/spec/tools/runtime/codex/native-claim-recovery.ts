import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { inspectClaim, manageClaim, type ManagedClaimDeps, type Reservation } from "../../claims/managed";
import { planClaim } from "../../claims/managed-owner";
import { claimOriginKey, finishClaim, openClaimStore, sameMessage } from "../../claims/managed-store";
import { readHolder } from "../../claims/remote";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { loadProtectedWorkspaces } from "../../workspaces/list";
import { sameSession, sameSource } from "../identity";
import { verifyWriter } from "../writer-contract";
import { captureActiveCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { pinnedWriterHost } from "./installed-selection";
import { managedReaders, type NativeWorkspace } from "./managed";
import { approvedNativeClaim, runNativeClaim, type NativeClaim, type NativeClaimApproval } from "./native-claim";
import { installedPair } from "./ownership-entry";
import { leasedProject, leasedWriterHosts, writerPin } from "./paired-operations-scope";
import type { WriterProjectEvidence } from "./writer-pair";
import { initialWriterProject } from "./writer-project";
import { journal } from "./native-claim-journal";

export { completedTakeReceipt, nativeClaimReceipt } from "./native-claim-journal";

type Mutation = Exclude<NativeClaim, { action: "preview" }>;
type Approve = Parameters<typeof runNativeClaim>[1];
type Outcome = Result<"taken" | "released">;
const changed = { ok: false, reason: "Cannot verify this native claim attempt. Preserve the reservation and reconcile ownership." } as const;

export function canStartNativeClaim(request: Mutation, pair: Reservation): boolean {
  if (!pair.originKey) return false;
  if (request.action === "take") return !pair.remote && !pair.local;
  return !!pair.local && !!pair.remote && isDeepStrictEqual(pair, request.expected);
}

type Journal = ReturnType<typeof journal>;

async function reconcile(cwd: string, request: Mutation, claims: ManagedClaimDeps, receipt: Journal, head: string): Promise<Outcome> {
  const first = await inspectClaim(cwd, request, claims);
  if (!first.ok || first.value.head !== head || first.value.pending) return changed;
  const git = gitAt(cwd, claims.runner);
  const { pair } = first.value;
  const store = openClaimStore(git, request, pair, claims.verifyLease, head);
  if (!store.ok) return changed;
  try {
    const fresh = await inspectClaim(cwd, request, claims);
    if (!fresh.ok || fresh.value.pending || fresh.value.head !== head || !isDeepStrictEqual(pair, fresh.value.pair)) return changed;
    const { actor } = fresh.value;
    const { local, remote } = pair;
    if (request.action === "take") {
      if (!remote || !receipt.matches(remote.sha) || !sameMessage(git, remote.sha, remote.document.record)) return changed;
      const plan = planClaim(pair, request, actor);
      if (!plan.ok || (plan.value.kind !== "recovered" && plan.value.kind !== "already-yours")) return changed;
      if (local && !isDeepStrictEqual(local.record, { ...remote.document.record, originClaimSha: remote.sha, originKey: pair.originKey }))
        return changed;
      const result = finishClaim(store.value, plan.value, remote.sha);
      return result.ok ? { ok: true, value: "taken" } : changed;
    }
    const expected = request.expected;
    if (remote || (local && receipt.archived) || !expected.remote || !expected.local || expected.originKey !== pair.originKey
      || expected.local.claim.branch !== actor.branch || !sameMessage(git, expected.remote.sha, expected.remote.document.record)
      || (local && !isDeepStrictEqual(local, expected.local))) return changed;
    const plan = planClaim(expected, request, actor);
    if (!plan.ok || plan.value.kind !== "released") return changed;
    if (!receipt.matches(expected.remote.sha, store.value.bytes)) return changed;
    const result = finishClaim(store.value, local ? plan.value : { kind: "unheld" });
    return result.ok ? { ok: true, value: "released" } : changed;
  } finally { store.value.lock.release(); }
}

type ClaimBoard = NativeWorkspace & Pick<RuntimeBoardInputs, "documents" | "remoteDocuments" | "sessionDocs">;

export function recoveryWriters(scope: Pick<NativeClaimApproval, "cwd" | "own" | "common" | "selectionId" | "claudeRoot" | "codexRoot">,
  host: ReturnType<typeof pinnedWriterHost>, verify: VerifyLease, runner: Runner = systemRunner) {
  const { cwd, own, common } = scope;
  let pin: ReturnType<typeof writerPin>;
  return async (data: ClaimBoard, baseline: WriterProjectEvidence, request: Mutation) => {
    const inventory = () => verify().ok
      ? leasedProject(common, baseline, data, { runner, board: data, locked: pin ? request : undefined }) : undefined;
    const round = await leasedWriterHosts(host.readHost, { cwd, own, snapshot: data.snapshot }, inventory);
    if (!round || !verify().ok || host.selectionId !== scope.selectionId) return false;
    const [claude, codex] = round.hosts;
    if (!claude || !codex || claude.installations[0]?.root !== scope.claudeRoot || codex.installations[0]?.root !== scope.codexRoot) return false;
    const fresh = writerPin(own, round.project, round.hosts, data);
    if (!fresh || (pin && !isDeepStrictEqual(pin, fresh))) return false;
    pin = fresh;
    return true;
  };
}

async function recoveryHost(scope: NativeClaimApproval) {
  const { cwd, own, revision, executionPath } = scope;
  const selection = { cwd, revision, executionPath, expectedOwn: own };
  const active = await captureActiveCodex(selection);
  if (!active.ok || active.value.selectionId !== scope.selectionId
    || !("binding" in active.value) || active.value.binding !== scope.binding) return;
  return pinnedWriterHost({ ...selection, async read(dir, source, signal) {
    if (signal.aborted || dir !== cwd) return changed;
    const snapshot = { source, cwd, state: "complete" } as const;
    if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
    if (!sameSource(source, LOCAL_CODEX)) return changed;
    const row = await active.value.refresh(signal);
    return row.ok ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : changed;
  } });
}

async function recoveryContext(scope: NativeClaimApproval, request: Mutation, recovering: boolean, verifyLease: VerifyLease) {
  const { cwd, own, holder, common, operation } = scope;
  const installations = installedPair(scope);
  if (!installations.ok || !verifyLease().ok) return;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok || !sameSession(own, native.value.own)
    || !isDeepStrictEqual(holder, native.value.holder) || native.value.common !== common) return;
  const readers = native.value;
  const project = await initialWriterProject(cwd, readers);
  if (!project.ok || !verifyLease().ok) return;
  const git = gitAt(cwd, systemRunner);
  const workspace = () => {
    const trees = loadProtectedWorkspaces(git);
    return trees.ok ? trees.value.find(tree => tree.path === cwd) : undefined;
  };
  const tree = workspace();
  if (!tree || (request.action === "release" && tree.branch !== request.expected.local?.claim.branch)) return;
  const { head } = tree;
  const target = (claim: { spec: string; phase: string }) => claim.spec === request.spec && claim.phase === request.phase;
  if (!recovering && !canStartNativeClaim(request, {
    originKey: scope.originKey, local: project.value.documents.find(row => target(row.claim)),
    remote: project.value.remoteDocuments.find(row => target(row.document.claim)),
  })) return;
  const receipt = journal(scope, request, head);
  if (receipt.exists !== recovering) return;
  const writer = { projectDir: cwd, runner: systemRunner, own, installations: installations.value, inspectCandidate, verifyLease };
  const verify = () => {
    const dir = gitCommonDir(git);
    const origin = claimOriginKey(git);
    if (!dir.ok || realpathSync(dir.value) !== common || !origin.ok || origin.value !== scope.originKey
      || realpathSync(process.cwd()) !== cwd || !isDeepStrictEqual(tree, workspace())
      || !isDeepStrictEqual(readHolder(git, hostname()), holder)) return changed;
    const valid = verifyWriter(writer, operation.generation);
    return valid.ok && receipt.current() ? valid : changed;
  };
  if (!verify().ok) return;
  const host = await recoveryHost(scope);
  if (!host || !verify().ok) return;
  return { host, verify, readers, project: project.value, target, git, head, receipt };
}

async function underLease(scope: NativeClaimApproval, request: Mutation, recovering: boolean, verifyLease: VerifyLease): Promise<Outcome> {
  const context = await recoveryContext(scope, request, recovering, verifyLease);
  if (!context) return changed;
  const { host, verify, readers, project, target, git, head, receipt } = context;
  const { cwd, own, holder } = scope;
  const checkWriters = recoveryWriters(scope, host, verify);
  let baseline = project;
  const claims: ManagedClaimDeps = {
    own, holder, verifyLease: verify, now: () => new Date().toISOString(),
    runner: recovering ? systemRunner : receipt.publish(verify),
    async read() {
      const result = await readers.read();
      if (!result.ok) return result;
      const data = result.value;
      if (data.worktrees.find(tree => tree.path === cwd)?.head !== head
        || !await checkWriters(data, baseline, request)) return changed;
      return result;
    },
  };
  const result = recovering ? await reconcile(cwd, request, claims, receipt, head) : await manageClaim(cwd, request, claims);
  if (!result.ok) return changed;
  if (request.action === "take") {
    return result.value === "taken" && receipt.complete(verify) ? { ok: true, value: "taken" } : changed;
  }
  const { remote } = request.expected;
  if (result.value !== "released" || !remote || !receipt.matches(remote.sha)) return changed;
  baseline = { ...baseline, documents: baseline.documents.filter(row => !target(row.claim)),
    remoteDocuments: baseline.remoteDocuments.filter(row => !target(row.document.claim)) };
  const empty = { originKey: scope.originKey };
  const store = openClaimStore(git, request, empty, verify, head);
  if (!store.ok) return changed;
  try {
    const last = await inspectClaim(cwd, request, claims);
    if (!last.ok || last.value.head !== head || last.value.pending || last.value.pair.local || last.value.pair.remote
      || last.value.pair.originKey !== scope.originKey) return changed;
    const clear = () => finishClaim(store.value, { kind: "unheld" }).ok;
    return receipt.retire(clear) ? { ok: true, value: "released" } : changed;
  } finally { store.value.lock.release(); }
}

async function attempt(input: Mutation, approve: Approve, recovering: boolean): Promise<Outcome> {
  try {
    const request = structuredClone(input);
    if (request.action !== "take" && request.action !== "release") return changed;
    let proposed: NativeClaimApproval | undefined;
    await runNativeClaim(request, async scope => { proposed = scope; return changed; });
    if (!proposed || !await approvedNativeClaim(proposed, approve)) return changed;
    const scope = proposed;
    return await withWorkspaceLease(scope.cwd, systemRunner, verify => underLease(scope, request, recovering, verify));
  } catch { return changed; }
}

export function runRecoverableNativeClaim(request: Mutation, approve: Approve) {
  return attempt(request, approve, false);
}

export function recoverNativeClaim(request: Mutation, approve: Approve) {
  return attempt(request, approve, true);
}
