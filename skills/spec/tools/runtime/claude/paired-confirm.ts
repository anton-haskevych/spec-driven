import { orientationBinding } from "./file-bindings";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import { laterStart } from "../../commands/managed-pickup-plan";
import { isPhaseId } from "../../context/request";
import { managedPack } from "../../context/managed-pack";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { defaultBranch, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { loadSettings } from "../../playbook/settings";
import { openQuestionOn } from "../../questions/on-phase";
import { recordViewOf } from "../../record/read";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { inspectCandidate } from "../codex/candidate";
import type { EntryReceipt } from "../codex/entry-success";
import { readCodexInstallation, type CodexInstallation } from "../codex/installation";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import { managedReaders, type NativeWorkspace } from "../codex/managed";
import type { WriterProjectEvidence } from "../codex/writer-pair";
import { enterManaged } from "../codex/managed-entry";
import { entryFile, pendingIntent, readEntry, rememberEntry, successFile } from "../codex/managed-entry-intent";
import { installedPair } from "../codex/ownership-entry";
import { refreshProject } from "../codex/paired-operations-scope";
import { syncEntry, syncEvidence } from "../codex/sync-entry";
import { managedWriterPort, nativeScope } from "../codex/writer-project";
import { sameSession, sessionKey } from "../identity";
import { verifyWriter } from "../writer-contract";
import { captureActiveClaude, type ClaudeEntryReceipt } from "./active-capture";
import { savePeerSelection } from "../codex/peer-selection-proof";
import { managedClaude } from "./managed";
import type { ClaudeApprovals } from "./managed-request-authority";
import { claudeResumeTarget, runClaudePairedContext } from "./paired-context";
import { currentClaudeWithPeers, type ClaudePairedDeps } from "./paired-entry";

type Request = { cwd: string; request: string; generation: string; action: "resume" | "confirm" };
type Scope = {
  action: Request["action"]; request: string; generation: string; receipt: ClaudeEntryReceipt;
  codex: CodexInstallation; confirmation: PickupConfirmation; packDigest: string;
  firstStart?: { step: "sync" | "start"; prior: string };
};
type Evidence = { scope: Scope; turn: string } & (
  | { kind: "orientation" }
  | { kind: "confirmed-resume"; completed: string; approved: boolean; unanswered: boolean }
);

export interface ClaudePickupAuthority {
  read(scope: Scope, signal: AbortSignal): Promise<Result<Evidence>>;
}

type Outcome = { kind: "orientation"; pack: string } | { kind: "ready"; pack: string; receipt: EntryReceipt };
type ManagedOutcome = Outcome | { kind: "reorient"; head: string };
const DENIED = { ok: false, reason: "verify Stage A and separate user approval for this exact Claude pickup" } as const;
const CHANGED = { ok: false, reason: "Claude pickup changed, repeat orientation before confirming" } as const;
const INTERRUPTED = { ok: false, reason: "preserve work and reconcile the attempted claim and registration before editing" } as const;

function turnId(id: string, scope: Scope) {
  return typeof id === "string" && id.length <= 512 && id === id.trim() && terminalWord(id)
    && id !== scope.receipt.selectionId && id !== scope.receipt.ref.id;
}

export function validClaudePickup(scope: Scope, evidence: Evidence): boolean {
  const { firstStart, confirmation } = scope;
  if (!!firstStart !== !!confirmation.fresh || (firstStart && (confirmation.docs !== "main" || confirmation.plan !== "files"
    || !isPhaseId(firstStart.prior) || firstStart.prior === confirmation.phase
    || (firstStart.step !== "sync" && firstStart.step !== "start")))) return false;
  const { turn } = evidence;
  if (!turnId(turn, scope)) return false;
  if (scope.action === "resume") return isDeepStrictEqual(evidence, { scope, turn, kind: "orientation" });
  if (scope.action !== "confirm" || evidence.kind !== "confirmed-resume") return false;
  const { completed } = evidence;
  return turnId(completed, scope) && completed !== turn && isDeepStrictEqual(evidence, {
    scope, turn, completed, kind: "confirmed-resume", approved: true, unanswered: false,
  });
}

async function decision(read: ClaudePickupAuthority["read"], scope: Scope) {
  const signal = AbortSignal.timeout(5_000);
  const expired = Promise.withResolvers<typeof DENIED>();
  signal.addEventListener("abort", () => expired.resolve(DENIED), { once: true });
  const result = await Promise.race([read(structuredClone(scope), signal), expired.promise]);
  if (!signal.aborted && result.ok === true && validClaudePickup(scope, result.value)) return { ...structuredClone(result.value), scope };
}

function digest(text: string) {
  return Bun.CryptoHasher.hash("sha256", text, "hex");
}

async function bindPickup({ action, cwd, request, generation }: Request, read: ClaudePickupAuthority["read"], deps?: ClaudePairedDeps) {
  const explicit = claudeResumeTarget(request);
  if (!explicit) return DENIED;
  const active = await captureActiveClaude(AbortSignal.timeout(5_000), deps?.capture);
  if (!active.ok || active.value.receipt.cwd !== cwd) return CHANGED;
  const { receipt, refresh } = active.value;
  const { ref, common, assetsAtEntry: { root: claudeRoot, revision, version } } = receipt;
  const installed = configuredCodexInstallation();
  const query = { cwd, source: LOCAL_CODEX, revision };
  const catalog = () => deps ? readCodexInstallation(query, deps.codex) : installed(query);
  const first = await catalog();
  if (!first.ok || first.value.version !== version) return CHANGED;
  const pair = installedPair({ cwd, runtime: "claude", revision, claudeRoot, codexRoot: first.value.root });
  if (!pair.ok) return CHANGED;
  const native = await managedReaders(cwd, "claude", deps?.managed);
  if (!native.ok || native.value.common !== common || !sameSession(native.value.own, ref)) return CHANGED;
  const { own, holder, initial, initialClaudeProcesses, refreshWorkspace } = native.value;
  const runner = deps?.managed.runner ?? systemRunner;
  const git = gitAt(cwd, runner);
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  const base = defaultBranch(cwd, runner);
  if (!branch.ok || !branch.value || !head.ok || !base) return CHANGED;
  const { spec, phase } = explicit;
  const target = { spec, phase, branch: branch.value, head: head.value, defaultBranch: base, docs: loadSettings(cwd).docs };
  const file = entryFile(git, own, target);
  if (!file.ok) return CHANGED;
  const marker = file.value + ".claude";
  const before = readEntry(marker);
  const prior = readEntry(file.value);
  if (action === "confirm" && (!before || !prior)) return DENIED;

  const inventory = managedWriterPort(async () => CHANGED, { runner, sessions: async () => native });
  if (!(await inventory.sessions(cwd, "claude")).ok) return CHANGED;
  const project = await inventory.readProject(cwd, own, initial, AbortSignal.timeout(15_000));
  const participating = (state: WriterProjectEvidence, workspace: Pick<NativeWorkspace, "snapshot" | "claudeProcesses">) =>
    currentClaudeWithPeers(receipt, state, workspace, pair.value, deps?.codex);
  if (!project.ok || !await participating(project.value, { snapshot: initial, claudeProcesses: initialClaudeProcesses }))
    return CHANGED;
  let baseline = project.value;
  const initialStart = baseline.startDirs.get(sessionKey(ref));
  let approved: Evidence | undefined;
  const writer = { own, runner, installations: pair.value, inspectCandidate, projectDir: cwd };
  const current = async () => {
    if (approved && !isDeepStrictEqual(approved, await decision(read, approved.scope))) return CHANGED;
    const latest = await catalog();
    if (!isDeepStrictEqual(first, latest)) return CHANGED;
    const workspace = await refreshWorkspace();
    const caller = await refresh(AbortSignal.timeout(5_000));
    if (!workspace.ok || !caller.ok || !isDeepStrictEqual(caller.value, receipt)
      || !await participating(baseline, workspace.value) || readEntry(marker) !== before) return CHANGED;
    return workspace;
  };
  const claims: OwnershipDeps = {
    own, holder, runner, now: () => new Date().toISOString(),
    verifyWriter: verifyLease => readEntry(marker) === before ? verifyWriter({ ...writer, verifyLease }, generation) : CHANGED,
    async read() {
      const board = await native.value.read();
      if (!board.ok || !board.value.remoteDocuments) return CHANGED;
      const inputs = board.value;
      const joined = inputs.plans.joined(spec);
      if (action === "confirm" && joined && openQuestionOn(joined, phase)) return DENIED;
      const workspace = await current();
      if (!workspace.ok || !isDeepStrictEqual(nativeScope(inputs.snapshot), nativeScope(workspace.value.snapshot))) return CHANGED;
      const other = (row: { spec: string; phase: string }) => row.spec !== spec || row.phase !== phase;
      const { documents, remoteDocuments } = board.value;
      const taking = approved?.kind === "confirmed-resume";
      if (taking) {
        if (!isDeepStrictEqual(baseline.documents.filter(d => other(d.claim)), documents.filter(d => other(d.claim)))
          || !isDeepStrictEqual(baseline.remoteDocuments.filter(d => other(d.document.claim)),
            remoteDocuments.filter(d => other(d.document.claim)))) return CHANGED;
        baseline = { ...baseline, documents, remoteDocuments };
      }
      const next = refreshProject(common, baseline, workspace.value, inputs, taking ? { action: "take", spec, phase } : undefined);
      if (!next || initialStart !== next.startDirs.get(sessionKey(ref))
        || !await participating(next, inputs) || !await participating(next, workspace.value)) return CHANGED;
      baseline = next;
      return board;
    },
  };

  const authorize = async (confirmation: PickupConfirmation, pack: string, firstStart?: Scope["firstStart"]) => {
    approved = await decision(read, { action, request, generation, receipt, codex: first.value, confirmation, packDigest: digest(pack),
      ...(firstStart && { firstStart }) });
    if (!approved || (approved.kind === "confirmed-resume" && (!prior || orientationBinding(approved, prior) !== before))) return;
    if (firstStart) {
      const next = await managedPack(cwd, { ...target, fresh: true, mode: "resume" }, claims);
      if (!next.ok || next.value.kind !== "orientation" || next.value.pack !== pack || next.value.after?.phase !== firstStart.prior
        || !!next.value.syncRequired !== (firstStart.step === "sync")) return;
    } else {
      const context = await runClaudePairedContext({ cwd, request, generation }, deps);
      if (!context.ok || context.value !== pack) return;
    }
    if (readEntry(file.value) !== prior || readEntry(marker) !== before) return;
    return approved;
  };

  return { ok: true, value: {
    target, receipt, claims, writer, current, authorize, marker, before, file: file.value, prior, git,
  } } as const;
}

export async function runClaudePairedConfirm(input: Request, authority: ClaudePickupAuthority,
  deps?: ClaudePairedDeps): Promise<Result<Outcome>> {
  const result = await runPickup(input, authority, false, deps);
  if (!result.ok) return result;
  return result.value.kind === "reorient" ? CHANGED : { ok: true, value: result.value };
}

export async function runManagedClaudePickup(input: Request, caller: ClaudeEntryReceipt, approvals?: ClaudeApprovals) {
  const { managedPickup } = await import("./managed-request-authority");
  const source = managedPickup(defaultClaudeHome({}), caller, approvals);
  const result = await runPickup(input, source.authority, true);
  return { source, result };
}

export function runClaudeFirstStart(input: Request, step: "sync" | "start", authority: ClaudePickupAuthority, deps: ClaudePairedDeps) {
  if (!deps?.managed || !deps.capture || !deps.codex || (step !== "sync" && step !== "start")) return Promise.resolve(DENIED);
  return runPickup(input, authority, step, deps);
}

async function runPickup(input: Request, authority: ClaudePickupAuthority, allowStart: boolean | "sync" | "start",
  deps?: ClaudePairedDeps): Promise<Result<ManagedOutcome>> {
  let attempted = false;
  try {
    const { action, cwd, request, generation } = structuredClone(input);
    if (!generation || (action !== "resume" && action !== "confirm")
      || !isDeepStrictEqual(input, { action, cwd, request, generation }) || typeof authority?.read !== "function") return DENIED;
    const bound = await bindPickup({ action, cwd, request, generation }, authority.read.bind(authority), deps);
    if (!bound.ok) return bound;
    const { target: live, receipt, claims, writer, current, authorize, marker, before, file, prior, git } = bound.value;
    const { runner } = claims;
    const { ref } = receipt;
    const start = allowStart && await laterStart(cwd, live, git, { own: ref, user: claims.holder.user }, claims.read);
    const target = start ? start.target : live;
    let view: ReturnType<typeof recordViewOf>;
    const stage = await managedPack(cwd, { ...target, mode: "resume" }, claims, (_, __, inputs) => {
      view = recordViewOf(inputs.plans.record);
    });
    if (!stage.ok) return stage;
    if (stage.value.kind !== "orientation" || !!start !== !!stage.value.after) return CHANGED;
    const { pack } = stage.value;
    const sync = start && stage.value.syncRequired ? syncEvidence(stage.value) : undefined;
    if (typeof allowStart === "string" && (!start || allowStart !== (sync ? "sync" : "start"))) return CHANGED;
    const { attempt: unused, ...pin } = sync?.syncPin ?? {};
    const confirmation = sync ? { ...target, main: sync.syncPin.main, recordHead: sync.syncPin.recordHead,
      plan: sync.syncPin.plan, cwd, originKey: sync.syncPin.originKey, own: ref, holder: claims.holder } : stage.value.confirmation;
    if (!confirmation || (sync && !isDeepStrictEqual(confirmation, pin))) return CHANGED;
    const approved = await authorize(confirmation, pack, start ? { step: sync ? "sync" : "start", prior: start.prior } : undefined);
    if (!approved) return DENIED;
    const op = { shared: true, generation, target } as const;
    if (approved.kind === "orientation") {
      if (!(await current()).ok) return CHANGED;
      const intent = await rememberEntry(cwd, { ...op, action: "resume" }, stage.value, claims, view);
      if (!intent.ok) return intent;
      const text = orientationBinding(approved, intent.value.text);
      return await withWorkspaceLease<Outcome>(cwd, runner, async verify => {
        if (!(await current()).ok || !claims.verifyWriter(verify).ok || !pendingIntent(intent.value)
          || readEntry(successFile(file)) !== undefined || !verify().ok || !changeIfUnchanged(marker, before, text)) return CHANGED;
        return { ok: true, value: { kind: "orientation", pack } };
      });
    }
    if (sync) {
      const saved = parseJson(prior ?? "");
      if (!isRecord(saved) || !isRecord(saved.syncPin) || typeof saved.syncPin.attempt !== "string"
        || !isDeepStrictEqual(saved.syncPin, { ...confirmation, attempt: saved.syncPin.attempt })) return CHANGED;
      attempted = true;
      const synced = await syncEntry(cwd, { ...op, action: "resume" }, { ok: true,
        value: { ...sync, syncPin: { ...sync.syncPin, attempt: saved.syncPin.attempt } } }, claims);
      if (!synced.ok || synced.partialClaim || !(await current()).ok) return INTERRUPTED;
      return { ok: true, value: { kind: "reorient", head: synced.value.target.head } };
    }
    const managed = deps?.managed ?? { runner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(), env: process.env };
    attempted = true;
    const result = await enterManaged(cwd, { ...op, action: "confirm", confirmed: true, confirmation }, {
      expectedOwn: ref, claims,
      board: {
        ...writer, env: managed.env, now: () => new Date(),
        async refreshSessions() {
          const fresh = await current();
          return fresh.ok ? { ok: true, value: fresh.value.snapshot } : CHANGED;
        },
        readClaudeInitiator() {
          const live = managedClaude(managed, true);
          return live.ok && isDeepStrictEqual(live.value.processes.get(sessionKey(ref)), { pid: receipt.pid, procStart: receipt.procStart })
            ? live : CHANGED;
        },
      },
    });
    if (!result.ok || result.value.kind !== "ready" || result.value.mode !== "resume" || !(await current()).ok) return INTERRUPTED;
    savePeerSelection({ cwd, ref, target, generation, receipt: result.value.receipt, installations: writer.installations,
      instance: { kind: "claude-entry", pid: receipt.pid, procStart: receipt.procStart } }, receipt.selectionId);
    return { ok: true, value: { kind: "ready", pack: result.value.pack, receipt: result.value.receipt } };
  } catch { return attempted ? INTERRUPTED : CHANGED; }
}
