import { managedBoard, type ManagedBoardDeps, type ManagedBoardRequest } from "../../commands/managed-board";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import { managedSync, type SyncRequest } from "../../commands/managed-sync";
import { systemRunner } from "../../core/run";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { managedClaude } from "../claude/managed";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { managedReaders } from "./managed";
import { managedEnd, verifyEndGeneration, type EndOperation } from "./managed-end";
import { installedPair, type OwnershipEntryRequest } from "./ownership-entry";

type SyncDocs = { action: "sync-docs"; generation: string; request: SyncRequest };
export type CycleEntryRequest = Omit<OwnershipEntryRequest, "operation"> & { operation: ManagedBoardRequest | EndOperation | SyncDocs };

function isHandoff(operation: CycleEntryRequest["operation"]): operation is EndOperation {
  return operation.action === "handoff" || operation.action === "reconcile-handoff" || operation.action === "finish-handoff";
}

export async function runCycleEntry(input: CycleEntryRequest, readers = managedReaders) {
  try {
    const request = structuredClone(input);
    const { cwd, runtime, operation } = request;
    const { generation } = operation;
    if (!generation) return { ok: false, reason: "missing writer generation" } as const;
    if (isHandoff(operation)) {
      const checked = verifyEndGeneration(operation);
      if (!checked.ok) return checked;
    }
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(cwd, runtime);
    if (!native.ok) return native;
    const { own, holder, read, refreshSessions } = native.value;
    const writer = { projectDir: cwd, runner: systemRunner, own, installations: pair.value, inspectCandidate };
    const board: ManagedBoardDeps = {
      ...writer, holder, read, env: process.env, refreshSessions, now: () => new Date(),
      readClaudeInitiator: () => managedClaude({
        runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
      }, true),
    };
    const ownership: OwnershipDeps = {
      own, holder, read, runner: systemRunner, now: () => new Date().toISOString(),
      verifyWriter: (verifyLease) => verifyWriter({ ...writer, verifyLease }, generation),
    };
    if (operation.action === "sync-docs") return await managedSync(cwd, operation.request, ownership);
    if (isHandoff(operation)) return await managedEnd(cwd, operation, ownership);
    return await managedBoard(cwd, operation, board);
  } catch {
    return { ok: false, reason: "cannot confirm managed operation, reconcile ownership and publication before retry" } as const;
  }
}
