import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { matchingMirror } from "../../claims/managed-owner";
import type { Holder } from "../../claims/remote-payload";
import { managedBoard, type ManagedBoardDeps, type ManagedBoardResult } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { managedClaude } from "../claude/managed";
import { sameSession } from "../identity";
import { inspectCandidate } from "./candidate";
import type { CycleEntryRequest } from "./cycle-entry";
import { installedSelection, type InstalledSelection, type InstalledSelectionDeps } from "./installed-selection";
import type { RestartCatalogs } from "./installed-restart";
import { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";
import { pendingProgress, recoverProgress, trackedProgress, type ProgressPin, type RecoveryMode, type RecoveryScope } from "./paired-board-recovery";
import type { WriterPair } from "./writer-pair";

export type PairedProgress = Extract<CycleEntryRequest["operation"], { action: "note" | "tick" }>;
export type BoardScope = WriterPair & {
  executionPath: string;
  selectionId: string;
  holder: Holder;
  common: string;
  operation: PairedProgress;
  recovery?: RecoveryScope;
};
export interface PairedBoardDeps extends Pick<ManagedBoardDeps, "runner" | "env" | "readClaudeInitiator"> {
  readers: typeof managedReaders;
  verifyRecovery?(sha: string): Promise<boolean>;
  catalogs?(): InstalledSelectionDeps;
}

const system: PairedBoardDeps = {
  env: process.env, runner: systemRunner, readers: managedReaders,
  readClaudeInitiator: () => managedClaude({
    runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
  }, true),
};
const CHANGED = { ok: false, reason: "cannot verify this writer and claim, refresh the board before retrying" } as const;
const DENIED = { ok: false, reason: "exact authority required for this joined note or task change" } as const;

export function boardWithCatalogs({ claude, codex }: RestartCatalogs): PairedBoardDeps {
  return { ...system, catalogs: () => ({ claude, codex }) };
}

export async function runPairedBoard(input: InstalledSelection, request: PairedProgress,
  authorize: (scope: BoardScope) => Promise<Result<true>>, deps: PairedBoardDeps = system, pin?: ProgressPin): Promise<ManagedBoardResult> {
  return dispatch(input, request, authorize, deps, undefined, pin);
}

export async function recoverPairedBoard(input: InstalledSelection, request: PairedProgress, mode: RecoveryMode,
  authorize: (scope: BoardScope) => Promise<Result<true>>, deps: PairedBoardDeps = system, pin?: ProgressPin): Promise<ManagedBoardResult> {
  if (mode !== "reconcile" && mode !== "retry") return DENIED;
  return dispatch(input, request, authorize, deps, mode, pin);
}

async function dispatch(input: InstalledSelection, request: PairedProgress, authorize: (scope: BoardScope) => Promise<Result<true>>,
  deps: PairedBoardDeps, mode?: RecoveryMode, approval?: ProgressPin): Promise<ManagedBoardResult> {
  try {
    const pin = structuredClone(approval);
    const operation = structuredClone(request);
    const { action, expected, phaseVersion, generation, spec, phase } = operation;
    if (typeof authorize !== "function" || (action !== "note" && action !== "tick")
      || !generation || !fullCommit(phaseVersion) || !expected?.originKey || !expected.local || !expected.remote) return DENIED;
    const { cwd, revision, executionPath } = input;
    const expectedOwn = structuredClone(input.expectedOwn);
    const { claim } = expected.local;
    if (claim.spec !== spec || claim.phase !== phase || claim.workspace !== cwd || !sameSession(claim.ref, expectedOwn)) return CHANGED;
    const selection = { cwd, revision, executionPath, expectedOwn, read: input.read.bind(input) };
    const discover = () => installedSelection(selection, undefined, deps.catalogs?.());
    const selected = await discover();
    if (!selected.ok) return selected;
    const pair = selected.value;
    const skills = action === "note" ? ["spec", "spec-handoff"] : ["spec", "spec-execute", "spec-resume", "spec-update"];
    if (pair.runtime === "codex" && !skills.some(skill => executionPath === join(pair.codexRoot, "skills", skill, "SKILL.md"))) return DENIED;
    const native = await deps.readers(cwd, pair.runtime);
    if (!native.ok) return native;
    const { common, holder, own, initialClaudeProcesses } = native.value;
    if (!sameSession(own, pair.own) || !matchingMirror(expected.local, expected.remote, holder)) return CHANGED;
    const target = { ...pair, executionPath, common, holder, operation };
    const pending = mode && pendingProgress(target, mode);
    if (mode && !pending) return CHANGED;
    const intended = pending ? { ...target, recovery: pending.scope } : target;
    const scope = structuredClone(intended);
    const approved = await authorize(scope);
    if (approved?.ok !== true || approved.value !== true || !isDeepStrictEqual(scope, intended)) return DENIED;
    const installations = installedPair(pair);
    if (!installations.ok) return installations;
    const bound: ManagedBoardDeps = {
      env: deps.env, runner: deps.runner, readClaudeInitiator: deps.readClaudeInitiator,
      own: pair.own, holder, installations: installations.value, inspectCandidate, now: () => new Date(),
      refreshSessions: () => native.value.refreshSessions(),
      async read() {
        const board = await native.value.read();
        if (!board.ok) return board;
        if (!isDeepStrictEqual(initialClaudeProcesses, board.value.claudeProcesses)) return CHANGED;
        const fresh = await discover();
        return fresh.ok && isDeepStrictEqual(fresh.value, pair) ? board : CHANGED;
      },
    };
    if (pending) return await recoverProgress(target, bound, pending, pin && { ...pin, verifyRecovery: deps.verifyRecovery });
    return await managedBoard(cwd, operation, { ...bound, seams: trackedProgress(target, pin) });
  } catch {
    return CHANGED;
  }
}
