import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { claimFile } from "../../claims/store";
import { stateDirIn } from "../../core/git";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { readCodexInstallation } from "../codex/installation";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import type { managedReaders, NativeWorkspace } from "../codex/managed";
import { refreshProject, unchangedClaims } from "../codex/paired-operations-scope";
import { readerRefused } from "../codex/shared-handoff";
import type { WriterProjectEvidence } from "../codex/writer-pair";
import { directories, nativeScope, readWriterInventory, type WriterInventory } from "../codex/writer-project";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { ClaudeEntryReceipt } from "./active-capture";
import { planScope } from "./active-plan-scope";
import { currentClaudeWithPeers, matchesClaudeClaim, type ClaudePairedDeps } from "./paired-entry";
import type { bindClaudeStep, ClaudeStepScope } from "./paired-progress-entry";

export type ActiveReaderStage =
  | "target" | "inventory-sessions" | "inventory-timeout" | "inventory-workspace" | "inventory-coverage" | "inventory-scope"
  | "inventory-processes" | "inventory-project" | "initial-writer" | "open-workspace" | "board" | "sessions"
  | "project" | "current" | "refresh" | "scope" | "claim-receipt" | "claim-owner" | "claim-transition"
  | "claims" | "refresh-project" | "start-directory" | "physical-directory"
  | "observed-attention" | "fresh-attention" | "observed-writer" | "fresh-writer";

const changed = { ok: false, reason: "Cannot verify the active Claude writer. Preserve the claim and check the installed pair." } as const;

function refuse(stage: ActiveReaderStage) {
  readerRefused(stage);
  return changed;
}

// An active entry proves only its own process. Never present it as a session init to writer selection.
export async function activeHandoffCatalog(caller: ClaudeEntryReceipt, deps?: ClaudePairedDeps) {
  const { cwd, assetsAtEntry: { revision, version } } = caller;
  const installed = configuredCodexInstallation();
  const query = { cwd, revision, source: LOCAL_CODEX };
  const catalog = () => deps ? readCodexInstallation(query, deps.codex) : installed(query);
  const first = await catalog();
  if (!first.ok || first.value.version !== version) return;
  return {
    selectionId: caller.selectionId, codex: first.value, readHost: async () => changed,
    current: async () => isDeepStrictEqual(first, await catalog()),
  };
}

type Held = Pick<NonNullable<Awaited<ReturnType<typeof bindClaudeStep<ClaudeStepScope>>>>,
  "common" | "target" | "proof" | "op" | "commonScope" | "editDeps" | "ports" | "git">;

export function handoffScope(caller: ClaudeEntryReceipt, inventory: WriterInventory,
  observed: NativeWorkspace, fresh: NativeWorkspace) {
  const before = nativeScope(observed.snapshot);
  const after = nativeScope(fresh.snapshot);
  if (before.sessions.size !== observed.snapshot.sessions.length || after.sessions.size !== fresh.snapshot.sessions.length
    || before.coverage.size !== observed.snapshot.coverage.length || after.coverage.size !== fresh.snapshot.coverage.length
    || !isDeepStrictEqual(before.coverage, after.coverage)) return false;
  if (isDeepStrictEqual(before.sessions, after.sessions)) return true;
  if (after.sessions.size <= before.sessions.size || !isDeepStrictEqual(observed.claudeProcesses, fresh.claudeProcesses)
    || !isDeepStrictEqual(observed.startDirs, fresh.startDirs)) return false;
  for (const [key, row] of before.sessions) if (!isDeepStrictEqual(row, after.sessions.get(key))) return false;
  for (const { ref, parent, continuation } of fresh.snapshot.sessions) {
    if (!before.sessions.has(sessionKey(ref)) && (!sameSource(ref.source, LOCAL_CODEX) || parent || continuation)) return false;
  }
  const first = planScope(caller, inventory, observed);
  return typeof first !== "string" && isDeepStrictEqual(first, planScope(caller, inventory, fresh));
}

// Only the guarded release may change the pinned claims, first on origin under
// the claim lock, then by removing the exact local mirror after release.
function releaseProgress(held: Held, release: boolean) {
  const { common, target: { spec, phase }, proof, op, commonScope: { caller } } = held;
  const lock = claimFile(stateDirIn(common, "claims"), spec, phase) + ".lock";
  const matches = (claim: { spec: string; phase: string }) => claim.spec === spec && claim.phase === phase;
  let stage: "initial" | "held" | "released" | "removed" = "initial";
  return (project: WriterProjectEvidence, board: RuntimeBoardInputs) => {
    const locked = release && stage !== "initial" && lstatSync(lock, { throwIfNoEntry: false })?.isFile();
    const request = locked ? { action: "take", spec, phase } as const : undefined;
    if (stage === "initial") {
      const local = project.documents.find(row => matches(row.claim));
      const remote = project.remoteDocuments.find(row => matches(row.document.claim));
      const { originKey } = op.confirmation;
      const expected = { local, remote, originKey };
      if (!proof.proof.matchesClaim(expected)) return readerRefused("claim-receipt");
      if (!matchesClaudeClaim(caller, project, originKey,
        { action: "release", spec, phase, expected, generation: op.generation })) return readerRefused("claim-owner");
      stage = "held";
    } else if (release && !unchangedClaims(project, board)) {
      if (stage === "held" && locked) {
        project = { ...project, remoteDocuments: project.remoteDocuments.filter(row => !matches(row.document.claim)) };
        stage = "released";
      } else if (stage === "released" && !locked) {
        project = { ...project, documents: project.documents.filter(row => !matches(row.claim)) };
        stage = "removed";
      } else return readerRefused("claim-transition");
    }
    if (unchangedClaims(project, board)) return { project, request };
    readerRefused("claims");
  };
}

export function activeHandoffReaders(held: Held, release: boolean): typeof managedReaders {
  const { common, editDeps: native, commonScope: { caller }, ports } = held;
  const { cwd, ref } = caller;
  const key = sessionKey(ref);
  const advance = releaseProgress(held, release);
  let initial: WriterProjectEvidence | undefined;
  let project: WriterProjectEvidence | undefined;

  async function check(observed: NativeWorkspace, board?: RuntimeBoardInputs) {
    if (!initial || !project) return readerRefused("project");
    if (!await ports.current()) return readerRefused("current");
    const fresh = await native.refreshWorkspace();
    if (!fresh.ok) return readerRefused("refresh");
    const state = board ? advance(project, board) : { project, request: undefined };
    if (!state) return false;
    const next = refreshProject(common, state.project, fresh.value, board, state.request);
    const start = initial.startDirs.get(key);
    if (!next) return readerRefused("refresh-project");
    if (!handoffScope(caller, next, observed, fresh.value)) return readerRefused("scope");
    if (start !== next.startDirs.get(key)) return readerRefused("start-directory");
    if (start && initial.physicalDirectories.get(start) !== next.physicalDirectories.get(start)) return readerRefused("physical-directory");
    for (const [source, workspace] of [["observed", observed], ["fresh", fresh.value]] as const) {
      const row = workspace.snapshot.sessions.find(s => sameSession(s.ref, ref));
      if (row?.attention) return readerRefused(`${source}-attention`);
      if (!await currentClaudeWithPeers(caller, next, workspace, native.installations)) return readerRefused(`${source}-writer`);
    }
    project = next;
    return true;
  }

  return async (dir, runtime) => {
    if (dir !== cwd || runtime !== "claude") return refuse("target");
    if (!initial) {
      if (!sameSession(native.own, ref)) return refuse("inventory-sessions");
      const signal = AbortSignal.timeout(15_000);
      const observed = { snapshot: native.initial, startDirs: native.initialStartDirs, claudeProcesses: native.initialClaudeProcesses };
      try {
        const fresh = await native.refreshWorkspace();
        if (signal.aborted) return refuse("inventory-timeout");
        if (!fresh.ok) return refuse("inventory-workspace");
        const { snapshot, startDirs, claudeProcesses } = fresh.value;
        if (snapshot.coverage.some(row => row.state !== "complete")) return refuse("inventory-coverage");
        if (!isDeepStrictEqual(claudeProcesses, native.initialClaudeProcesses)) return refuse("inventory-processes");
        // A registration counts as live if its actor was present in either scan.
        const sessions = [...native.initial.sessions, ...snapshot.sessions];
        const inventory = readWriterInventory(held.git, cwd, native, sessions, signal);
        if (signal.aborted) return refuse("inventory-timeout");
        if (!inventory.ok) return refuse("inventory-project");
        if (!handoffScope(caller, inventory.value, observed, fresh.value)) return refuse("inventory-scope");
        const physicalDirectories = directories(snapshot, startDirs);
        if (!physicalDirectories) return refuse("inventory-project");
        const evidence = { ...inventory.value, physicalDirectories, startDirs };
        if (!await currentClaudeWithPeers(caller, evidence, observed, native.installations)) return refuse("initial-writer");
        if (signal.aborted) return refuse("inventory-timeout");
        initial = project = evidence;
      } catch {
        return refuse("inventory-project");
      }
    }
    const workspace = await native.refreshWorkspace();
    if (!workspace.ok) return refuse("open-workspace");
    if (!await check(workspace.value)) return changed;
    return { ok: true, value: {
      ...native,
      async read() {
        const result = await native.read();
        if (!result.ok) return refuse("board");
        return await check(result.value, result.value) ? result : changed;
      },
      async refreshSessions() {
        const result = await native.refreshWorkspace();
        if (!result.ok) return refuse("sessions");
        return await check(result.value) ? { ok: true, value: result.value.snapshot } : changed;
      },
    } };
  };
}
