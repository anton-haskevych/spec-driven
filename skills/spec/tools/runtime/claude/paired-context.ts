import { isDeepStrictEqual } from "node:util";
import { observedHere } from "../../commands/managed-status-claims";
import { managedPack } from "../../context/managed-pack";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { gitAt, stateDir } from "../../core/git";
import type { Result } from "../../core/result";
import { defaultBranch, systemRunner } from "../../core/run";
import { LOCAL_CODEX, type SessionSnapshot } from "../sessions";
import { SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import type { VerifyLease } from "../../workspaces/coordination";
import { inspectCandidate } from "../codex/candidate";
import { readCodexInstallation, type CodexInstallationReader } from "../codex/installation";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import { managedReaders, type ManagedReaderDeps, type NativeWorkspace } from "../codex/managed";
import { installedPair } from "../codex/ownership-entry";
import { nativeScope } from "../codex/writer-project";
import { sameSession, sessionKey } from "../identity";
import { writerFloorRefusal } from "../writer-protection";
import { readWriterGeneration, verifyWriter } from "../writer-contract";
import { captureActiveClaude, type ClaudeCaptureDeps, type ClaudeEntryReceipt } from "./active-capture";

export interface ClaudePairedDeps {
  capture: ClaudeCaptureDeps;
  managed: ManagedReaderDeps;
  codex: CodexInstallationReader;
}

const CHANGED = { ok: false, reason: "cannot verify this Claude context, refresh the installed pair and caller" } as const;

export function claudeResumeTarget(request: string) {
  const { mode, name, hint } = parseContextRequest([request], () => true);
  if (mode !== "resume" || !name || !SPEC_NAME.test(name) || !hint || !isPhaseId(hint)) return;
  return { mode, spec: name, phase: normalizePhaseHint(hint) } as const;
}

function callerMatches(receipt: ClaudeEntryReceipt, { snapshot, claudeProcesses }: Pick<NativeWorkspace, "snapshot" | "claudeProcesses">) {
  const { ref, cwd, pid, procStart } = receipt;
  const caller = snapshot.sessions.find(row => sameSession(row.ref, ref));
  return observedHere(snapshot, ref, cwd) && snapshot.coverage.every(row => row.state === "complete")
    && caller?.status === "busy" && !caller.parent && !caller.continuation
    && isDeepStrictEqual(claudeProcesses.get(sessionKey(ref)), { pid, procStart });
}

// Only the named Stage A interpolation can use this path. Ordinary dispatch
// independently rechecks the writer floor while holding its legacy lease.
export async function routeClaudePickup(
  cwd: string, args: readonly string[], ordinary: () => Promise<string>, deps?: ClaudePairedDeps,
): Promise<string> {
  const request = args[1];
  if (args[0] !== "context" || args.length !== 2 || !request || !claudeResumeTarget(request)) return ordinary();
  const state = stateDir(gitAt(cwd, deps?.managed.runner ?? systemRunner));
  if (!state.ok) return ordinary();
  const protectedBy = writerFloorRefusal(state.value);
  if (!protectedBy) return ordinary();
  const result = await runClaudePairedContext({ cwd, request }, deps);
  if (!result.ok) throw Error("writer protection: " + protectedBy + ". " + result.reason);
  return result.value;
}

export async function bindClaudeRead(cwd: string, deps?: ClaudePairedDeps, direct?: readonly string[], generation?: string) {
  const active = await captureActiveClaude(AbortSignal.timeout(5_000), deps?.capture, direct);
  if (!active.ok) return active;
  const { receipt, refresh } = active.value;
  if (receipt.cwd !== cwd) return CHANGED;
  const { ref, common, assetsAtEntry: { root: claudeRoot, revision, version } } = receipt;
  const installed = configuredCodexInstallation();
  const query = { source: LOCAL_CODEX, cwd, revision };
  const catalog = () => deps ? readCodexInstallation(query, deps.codex) : installed(query);
  const first = await catalog();
  if (!first.ok || first.value.version !== version) return CHANGED;
  const pair = installedPair({ cwd, runtime: "claude", claudeRoot, codexRoot: first.value.root, revision });
  if (!pair.ok) return pair;

  const native = await managedReaders(cwd, "claude", deps?.managed);
  if (!native.ok) return native;
  const { own, holder, initial, initialClaudeProcesses, read, refreshWorkspace } = native.value;
  if (native.value.common !== common || !sameSession(own, ref)
    || !callerMatches(receipt, { snapshot: initial, claudeProcesses: initialClaudeProcesses })) return CHANGED;
  const runner = deps?.managed.runner ?? systemRunner;
  const git = gitAt(cwd, runner);
  const writer = { projectDir: cwd, runner, own, installations: pair.value, inspectCandidate };
  return {
    ok: true, own, holder, initial, runner, git, read, receipt, installations: pair.value,
    verify(verifyLease: VerifyLease) {
      const context = { ...writer, verifyLease };
      if (generation !== undefined) return verifyWriter(context, generation);
      const current = readWriterGeneration(context);
      if (!current.ok) return current;
      generation = current.value;
      return { ok: true, value: true } as const;
    },
    async current(snapshot: SessionSnapshot) {
      const latest = await catalog();
      if (!latest.ok || !isDeepStrictEqual(first.value, latest.value)) return false;
      const workspace = await refreshWorkspace();
      if (!workspace.ok || !callerMatches(receipt, workspace.value)
        || !isDeepStrictEqual(nativeScope(snapshot), nativeScope(workspace.value.snapshot))) return false;
      const current = await refresh(AbortSignal.timeout(5_000));
      return current.ok && isDeepStrictEqual(current.value, receipt);
    },
    matches: (workspace: NativeWorkspace) => callerMatches(receipt, workspace),
  } as const;
}

export async function runClaudePairedContext(
  { cwd, request, generation }: { cwd: string; request: string; generation?: string }, deps?: ClaudePairedDeps,
): Promise<Result<string>> {
  try {
    const target = claudeResumeTarget(request);
    if (!target || generation === "") return { ok: false, reason: "provide the active generation and resume <spec> <phase>" };
    const bound = await bindClaudeRead(cwd, deps, undefined, generation);
    if (!bound.ok) return bound;
    const { own, holder, runner, git, read } = bound;
    const branch = git.out(["branch", "--show-current"]);
    const head = git.out(["rev-parse", "HEAD"]);
    const base = defaultBranch(cwd, runner);
    if (!branch.ok || !branch.value || !head.ok || !base) return CHANGED;
    const pickup = { ...target, branch: branch.value, head: head.value, defaultBranch: base, docs: loadSettings(cwd).docs };
    const result = await managedPack(cwd, pickup, {
      own, holder, runner, now: () => new Date().toISOString(),
      verifyWriter: bound.verify,
      async read() {
        const inputs = await read();
        if (!inputs.ok) return inputs;
        return bound.matches(inputs.value) && await bound.current(inputs.value.snapshot) ? inputs : CHANGED;
      },
    });
    if (!result.ok) return result;
    return result.value.kind === "orientation" ? { ok: true, value: result.value.pack } : CHANGED;
  } catch {
    return CHANGED;
  }
}
