import { homedir } from "node:os";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { allocateFreshWorkspace, freshWorkspaceProof } from "../../sessions/fresh-workspace";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { managedPlace, managedPrune } from "../../trees/managed-effects";
import type { ManagedTarget, ManagedTreeDeps } from "../../trees/managed-state";
import type { PruneOutcome } from "../../trees/prune";
import type { PruneCandidate } from "../../trees/prune-rules";
import { sameSource, sessionKey } from "../identity";
import type { SessionSnapshot } from "../sessions";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { managedReaders, type NativeWorkspace } from "./managed";
import { installedPair, type OwnershipEntryRequest } from "./ownership-entry";

export interface WorkspaceEntryRequest extends Omit<OwnershipEntryRequest, "operation"> {
  operation: ManagedTarget & { generation: string } & (
    { action: "create"; freshPath?: true } | { action: "reuse" } | ({ action: "prune" } & PruneCandidate)
  );
}

// In 0.177.1 Thread.cwd is captured per thread and both resume and turn/start allow cwd overrides.
export function pinThreadDirectories(initial: SessionSnapshot) {
  const captured = new Map<string, string>();
  for (const { ref, cwd } of initial.sessions) {
    if (sameSource(ref.source, LOCAL_CODEX)) captured.set(sessionKey(ref), cwd);
  }
  return function observe<T extends { snapshot: SessionSnapshot; startDirs: ReadonlyMap<string, string> }>(result: Result<T>): Result<T> {
    if (!result.ok) return result;
    const startDirs = new Map(result.value.startDirs);
    for (const { ref, cwd } of result.value.snapshot.sessions) {
      if (!sameSource(ref.source, LOCAL_CODEX)) continue;
      const key = sessionKey(ref);
      if (captured.has(key) && captured.get(key) !== cwd) return { ok: false, reason: "Codex thread directory changed during workspace operation" };
      captured.set(key, cwd);
      startDirs.set(key, cwd);
    }
    return { ok: true, value: { ...result.value, startDirs } };
  };
}

export async function runWorkspaceEntry(input: WorkspaceEntryRequest, readers = managedReaders): Promise<Result<string | PruneOutcome>> {
  try {
    const request = structuredClone(input);
    const { cwd, runtime, operation } = request;
    if (!operation.generation || !["create", "reuse", "prune"].includes(operation.action))
      return { ok: false, reason: "provide a workspace operation and active writer generation" };
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(cwd, runtime);
    if (!native.ok) return native;
    const { own, initial, initialClaudeProcesses, common, read, refreshWorkspace } = native.value;
    const scope = { ...operation, common };
    const fresh = "freshPath" in operation;
    if (fresh && (process.platform !== "darwin" || operation.action !== "create" || operation.freshPath !== true))
      return { ok: false, reason: "freshPath is only available for managed creation on Darwin" };
    const allocation = fresh ? allocateFreshWorkspace(scope, initialClaudeProcesses) : undefined;
    const proof = process.platform === "darwin" && operation.action !== "create" ? freshWorkspaceProof(scope) : undefined;
    const pin = pinThreadDirectories(initial);
    function observe<T extends NativeWorkspace>(result: Result<T>) {
      const current = pin(result);
      if (!current.ok || !proof) return current;
      return { ok: true, value: { ...current.value, startDirs: proof.directories(current.value) } } as const;
    }
    const writer = { projectDir: cwd, runner: systemRunner, own, installations: pair.value, inspectCandidate };
    const deps: ManagedTreeDeps = {
      runner: systemRunner, home: homedir(), own, sources: pair.value.map(({ source }) => source), legacySource: CLAUDE_CODE_SOURCE,
      verifyWriter(verifyLease) {
        const checked = verifyWriter({ ...writer, verifyLease }, operation.generation);
        return checked.ok && proof ? proof.verify() : checked;
      },
      read: async () => observe(await read()),
      refreshSessions: async () => observe(await refreshWorkspace()),
    };
    return operation.action === "prune"
      ? await managedPrune(cwd, operation, deps, proof?.didRemove)
      : await managedPlace(cwd, { ...operation, path: allocation?.path ?? operation.path }, deps, allocation?.reserve);
  } catch {
    return { ok: false, reason: "cannot verify installed workspace operation; preserve work and refresh host evidence" };
  }
}
