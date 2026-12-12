import { lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive, removeIfUnchanged } from "../../claims/atomic-file";
import { inspectClaim, manageClaim, type ManagedClaimDeps, type Reservation } from "../../claims/managed";
import { planClaim } from "../../claims/managed-owner";
import { claimOriginKey, finishClaim, openClaimStore, sameMessage } from "../../claims/managed-store";
import { readHolder } from "../../claims/remote";
import { validClaimSha } from "../../claims/remote-documents";
import { claimRef } from "../../claims/remote-payload";
import { claimFile } from "../../claims/store";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { loadProtectedWorkspaces } from "../../workspaces/list";
import { sameSession, sameSource } from "../identity";
import { archivedRelease, historyDirectory, readReceipt, releaseArchive } from "../native-claim-archive";
import { verifyWriter } from "../writer-contract";
import { writerJobRefusal } from "../writer-state";
import { captureActiveCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { pinnedWriterHost } from "./installed-selection";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { approvedNativeClaim, runNativeClaim, type NativeClaim, type NativeClaimApproval } from "./native-claim";
import { installedPair } from "./ownership-entry";
import { refreshProject, writerPin } from "./paired-operations-scope";
import { managedWriterPort } from "./writer-project";

type Mutation = Exclude<NativeClaim, { action: "preview" }>;
type Approve = Parameters<typeof runNativeClaim>[1];
type Outcome = Result<"taken" | "released">;
const changed = { ok: false, reason: "Cannot verify this native claim attempt. Preserve the reservation and reconcile ownership." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function canStartNativeClaim(request: Mutation, pair: Reservation): boolean {
  if (!pair.originKey) return false;
  if (request.action === "take") return !pair.remote && !pair.local;
  return !!pair.local && !!pair.remote && isDeepStrictEqual(pair, request.expected);
}

function receiptChecksum(scope: NativeClaimApproval, head: string, sha: string, mirror: string) {
  return digest([scope, head, sha, mirror]);
}

function receiptText(scope: NativeClaimApproval, head: string, sha: string, mirror: string) {
  return JSON.stringify({ schema: 1, sha, mirror, checksum: receiptChecksum(scope, head, sha, mirror) });
}

export function nativeClaimReceipt(scope: NativeClaimApproval, head: string, sha: string, bytes?: string) {
  return receiptText(scope, head, sha, digest(bytes ?? null));
}

export function completedTakeReceipt(scope: NativeClaimApproval, name: string, sha: string, checksum: string) {
  const { cwd, common, own, holder, originKey, revision, operation: { spec, phase, generation } } = scope;
  const completed = digest(["take", name, sha, checksum, cwd, common, own, holder, originKey, revision, spec, phase, generation]);
  return JSON.stringify({ schema: 2, sha, mirror: digest(null), checksum, completed });
}

function releasableReceipts(scope: NativeClaimApproval, name: string, saved: string, sha: string) {
  const { common } = scope;
  const dir = stateDirIn(common);
  const intents = join(dir, "handoff-intents");
  const entry = lstatSync(intents, { throwIfNoEntry: false });
  if (lstatSync(join(common, "spec-driven-pickup.json"), { throwIfNoEntry: false })
    || (entry && (!entry.isDirectory() || readdirSync(intents).length))
    || writerJobRefusal(dir, "rollback") || readReceipt(join(dir, name)) !== saved) return;
  const receipts = new Map<string, string>();
  for (const other of readdirSync(dir)) {
    if (/^(takeover-|release-|entry-)/.test(other)) return;
    if (other === name || !other.startsWith("native-claim-")) continue;
    if (!/^native-claim-[a-f0-9]{64}\.json$/.test(other)) return;
    const bytes = readReceipt(join(dir, other));
    const row = bytes && parseJson(bytes);
    if (!isRecord(row) || typeof row.sha !== "string" || !validClaimSha(row.sha)) return;
    if (row.sha !== sha) continue;
    if (receipts.size || typeof row.checksum !== "string" || !/^[a-f0-9]{64}$/.test(row.checksum)
      || bytes !== completedTakeReceipt(scope, other, sha, row.checksum)) return;
    receipts.set(other, bytes);
  }
  return receipts.set(name, saved);
}

function archiveReleasedClaim(scope: NativeClaimApproval, name: string, saved: string, clear: () => boolean) {
  const { common, operation } = scope;
  if (operation.action !== "release" || !operation.expected.remote) return false;
  const { sha } = operation.expected.remote;
  const receipts = releasableReceipts(scope, name, saved, sha);
  if (!receipts) return false;
  for (const [key, text] of receipts) {
    if (!clear() || !isDeepStrictEqual(receipts, releasableReceipts(scope, name, saved, sha))) return false;
    const active = stateDirIn(common, key);
    const history = historyDirectory(common);
    mkdirSync(history, { recursive: true });
    const archive = join(history, key);
    const evidence = key === name ? releaseArchive(scope, key, text) : text;
    if (readReceipt(archive) === undefined && !createExclusive(archive, evidence, crypto.randomUUID())) return false;
    if (readReceipt(archive) !== evidence || readReceipt(active) !== text || !removeIfUnchanged(active, text)) return false;
    receipts.delete(key);
  }
  return true;
}

function journal(scope: NativeClaimApproval, request: Mutation, head: string) {
  const { common, own, selectionId } = scope;
  const { action, spec, phase } = request;
  const key = digest([own, selectionId, action, spec, phase]);
  const name = "native-claim-" + key + ".json";
  const file = stateDirIn(common, name);
  const mirror = claimFile(stateDirIn(common, "claims"), spec, phase);
  const ref = claimRef(spec, phase);
  const text = (sha: string, bytes?: string) => nativeClaimReceipt(scope, head, sha, bytes);
  const history = () => readReceipt(join(historyDirectory(common), name));
  const original = history();
  const archived = original !== undefined && action === "release" ? archivedRelease(scope, name, original) : original;
  let saved = readReceipt(file);
  if (archived !== undefined && (action === "take" || (saved !== undefined && saved !== archived))) throw Error(changed.reason);
  const sealed = (sha: string) => completedTakeReceipt(scope, name, sha, receiptChecksum(scope, head, sha, digest(null)));
  const current = () => readReceipt(file) === saved && history() === original;
  return {
    exists: saved !== undefined || archived !== undefined,
    archived: archived !== undefined,
    current,
    complete(verify: VerifyLease) {
      const row = saved && parseJson(saved);
      if (!saved || !isRecord(row) || typeof row.sha !== "string" || !validClaimSha(row.sha) || !verify().ok) return false;
      const next = sealed(row.sha);
      return saved === next || (saved === text(row.sha) && changeIfUnchanged(file, saved, next));
    },
    retire(clear: () => boolean) {
      return saved === undefined ? archived !== undefined && clear() : archiveReleasedClaim(scope, name, saved, clear);
    },
    matches(sha: string, bytes?: string) {
      const evidence = saved ?? archived;
      if (!evidence) return false;
      if (action === "take") return evidence === text(sha) || evidence === sealed(sha);
      if (bytes !== undefined) return evidence === text(sha, bytes);
      const record = parseJson(evidence);
      return isRecord(record) && typeof record.mirror === "string" && /^[a-f0-9]{64}$/.test(record.mirror)
        && evidence === receiptText(scope, head, sha, record.mirror);
    },
    publish(verify: VerifyLease): Runner {
      return { run(argv, options) {
        if (argv[0] === "git" && argv[1] === "push") {
          const expected = request.action === "release" ? request.expected.remote?.sha : "";
          const sha = argv.at(-1)?.split(":")[0];
          const bytes = readEntry(mirror);
          if (saved !== undefined || sha === undefined || expected === undefined || argv.at(-1) !== sha + ":" + ref
            || !argv.includes("--force-with-lease=" + ref + ":" + expected)
            || (request.action === "take" ? !validClaimSha(sha) || bytes !== undefined
              : sha !== "" || !bytes || !isDeepStrictEqual(parseJson(bytes), request.expected.local?.record))
            || !verify().ok) throw Error(changed.reason);
          saved = text(sha || expected, bytes);
          if (!createExclusive(file, saved, crypto.randomUUID()) || !current()) throw Error(changed.reason);
        }
        return systemRunner.run(argv, options);
      } };
    },
  };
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

async function underLease(scope: NativeClaimApproval, request: Mutation, recovering: boolean, verifyLease: VerifyLease): Promise<Outcome> {
  const { cwd, own, holder, common, executionPath, revision, operation } = scope;
  const installations = installedPair(scope);
  const native = await managedReaders(cwd, "codex");
  if (!installations.ok || !native.ok || !sameSession(own, native.value.own)
    || !isDeepStrictEqual(holder, native.value.holder) || native.value.common !== common) return changed;
  const readers = native.value;
  const selection = { cwd, revision, executionPath, expectedOwn: own };
  const active = await captureActiveCodex(selection);
  if (!active.ok || active.value.selectionId !== scope.selectionId
    || !("binding" in active.value) || active.value.binding !== scope.binding) return changed;
  const host = pinnedWriterHost({ ...selection, async read(dir, source, signal) {
    if (signal.aborted || dir !== cwd) return changed;
    const snapshot = { source, cwd, state: "complete" } as const;
    if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
    if (!sameSource(source, LOCAL_CODEX)) return changed;
    const row = await active.value.refresh(signal);
    return row.ok ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : changed;
  } });
  const port = managedWriterPort(host.readHost, { runner: systemRunner, sessions: async () => native });
  await port.sessions(cwd, "codex");
  const project = await port.readProject(cwd, own, readers.initial, AbortSignal.timeout(10_000));
  if (!project.ok) return changed;
  const git = gitAt(cwd, systemRunner);
  const workspace = () => {
    const trees = loadProtectedWorkspaces(git);
    return trees.ok ? trees.value.find(tree => tree.path === cwd) : undefined;
  };
  const tree = workspace();
  if (!tree || (request.action === "release" && tree.branch !== request.expected.local?.claim.branch)) return changed;
  const { head } = tree;
  const target = (claim: { spec: string; phase: string }) => claim.spec === request.spec && claim.phase === request.phase;
  if (!recovering && !canStartNativeClaim(request, {
    originKey: scope.originKey, local: project.value.documents.find(row => target(row.claim)),
    remote: project.value.remoteDocuments.find(row => target(row.document.claim)),
  })) return changed;
  const receipt = journal(scope, request, head);
  if (receipt.exists !== recovering) return changed;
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
  let pin: ReturnType<typeof writerPin>;
  let baseline = project.value;
  const claims: ManagedClaimDeps = {
    own, holder, verifyLease: verify, now: () => new Date().toISOString(),
    runner: recovering ? systemRunner : receipt.publish(verify),
    async read() {
      const result = await readers.read();
      if (!result.ok) return result;
      const data = result.value;
      const current = refreshProject(common, baseline, data, data, pin ? request : undefined);
      if (!current || data.worktrees.find(tree => tree.path === cwd)?.head !== head) return changed;
      const signal = AbortSignal.timeout(10_000);
      const [claude, codex] = await Promise.all([CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => host.readHost(cwd, source, signal)));
      if (!claude?.ok || !codex?.ok || host.selectionId !== scope.selectionId
        || claude.value.installations[0]?.root !== scope.claudeRoot || codex.value.installations[0]?.root !== scope.codexRoot) return changed;
      const fresh = writerPin(own, current, [claude.value, codex.value], data);
      if (!fresh || (pin && !isDeepStrictEqual(pin, fresh))) return changed;
      pin = fresh;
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
