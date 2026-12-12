import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { claimFile } from "../../claims/store";
import { stateDirIn } from "../../core/git";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { readCodexInstallation } from "../codex/installation";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import type { managedReaders, NativeWorkspace } from "../codex/managed";
import { refreshProject, unchangedClaims } from "../codex/paired-operations-scope";
import type { WriterProjectEvidence } from "../codex/writer-pair";
import { managedWriterPort, nativeScope } from "../codex/writer-project";
import { sameSession, sessionKey } from "../identity";
import type { ClaudeEntryReceipt } from "./active-capture";
import { currentClaudeWithPeers, matchesClaudeClaim, type ClaudePairedDeps } from "./paired-entry";
import type { bindClaudeStep, ClaudeStepScope } from "./paired-progress-entry";

const changed = { ok: false, reason: "Cannot verify the active Claude writer. Preserve the claim and check the installed pair." } as const;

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
  "common" | "target" | "proof" | "op" | "commonScope" | "editDeps" | "ports">;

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
      if (!proof.proof.matchesClaim(expected) || !matchesClaudeClaim(caller, project, originKey,
        { action: "release", spec, phase, expected, generation: op.generation })) return;
      stage = "held";
    } else if (release && !unchangedClaims(project, board)) {
      if (stage === "held" && locked) {
        project = { ...project, remoteDocuments: project.remoteDocuments.filter(row => !matches(row.document.claim)) };
        stage = "released";
      } else if (stage === "released" && !locked) {
        project = { ...project, documents: project.documents.filter(row => !matches(row.claim)) };
        stage = "removed";
      } else return;
    }
    if (unchangedClaims(project, board)) return { project, request };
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
    if (!initial || !project || !await ports.current()) return false;
    const fresh = await native.refreshWorkspace();
    if (!fresh.ok || !isDeepStrictEqual(nativeScope(observed.snapshot), nativeScope(fresh.value.snapshot))) return false;
    const state = board ? advance(project, board) : { project, request: undefined };
    if (!state) return false;
    const next = refreshProject(common, state.project, fresh.value, board, state.request);
    const start = initial.startDirs.get(key);
    if (!next || start !== next.startDirs.get(key)
      || (start && initial.physicalDirectories.get(start) !== next.physicalDirectories.get(start))) return false;
    for (const workspace of [observed, fresh.value]) {
      const row = workspace.snapshot.sessions.find(s => sameSession(s.ref, ref));
      if (row?.attention || !await currentClaudeWithPeers(caller, next, workspace, native.installations)) return false;
    }
    project = next;
    return true;
  }

  return async (dir, runtime) => {
    if (dir !== cwd || runtime !== "claude") return changed;
    if (!initial) {
      const inventory = managedWriterPort(ports.readHost, {
        runner: systemRunner, sessions: async () => ({ ok: true, value: native }),
      });
      if (!(await inventory.sessions(cwd, runtime)).ok) return changed;
      const result = await inventory.readProject(cwd, ref, native.initial, AbortSignal.timeout(15_000));
      if (!result.ok || !await currentClaudeWithPeers(caller, result.value,
        { snapshot: native.initial, claudeProcesses: native.initialClaudeProcesses }, native.installations)) return changed;
      initial = project = result.value;
    }
    const workspace = await native.refreshWorkspace();
    if (!workspace.ok || !await check(workspace.value)) return changed;
    return { ok: true, value: {
      ...native,
      async read() {
        const result = await native.read();
        return result.ok && await check(result.value, result.value) ? result : changed;
      },
      async refreshSessions() {
        const result = await native.refreshWorkspace();
        return result.ok && await check(result.value) ? { ok: true, value: result.value.snapshot } : changed;
      },
    } };
  };
}
