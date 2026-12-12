import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import { matchingMirror, validHolder } from "../../claims/managed-owner";
import { claimOriginKey } from "../../claims/managed-store";
import { sameHolder, type Holder } from "../../claims/remote-payload";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readCodexInstallation, type CodexInstallationReader } from "../codex/installation";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import { managedReaders, type ManagedReaderDeps, type NativeWorkspace } from "../codex/managed";
import { runOwnershipEntry } from "../codex/ownership-entry";
import { codexPeers } from "../codex/peer-selection-codex";
import type { WriterInstallation } from "../writer-contract";
import { refreshProject } from "../codex/paired-operations-scope";
import type { WriterProjectEvidence } from "../codex/writer-pair";
import { managedWriterPort } from "../codex/writer-project";
import { sameSession, sameSource, sessionKey } from "../identity";
import { writerParticipation } from "../writer-participation";
import { captureActiveClaude, type ClaudeCaptureDeps, type ClaudeEntryReceipt } from "./active-capture";

type Target = { generation: string; spec: string; phase: string };
type Take = Target & { action: "take" };
type Takeover = Target & { action: "takeover"; expected: Reservation };
type Release = Target & { action: "release"; expected: Reservation };
type Operation = (Target & { action: "preview"; for: "release" | "takeover" }) | Take | Takeover | Release;

type ApprovalScope<T> = {
  receipt: ClaudeEntryReceipt; codexRoot: string; holder: Holder; originKey: string; operation: T;
};
type Approval<T> = (scope: ApprovalScope<T>) => Promise<Result<true>>;

export interface ClaudePairedEntry {
  cwd: string;
  operation: Operation;
  authorizeTake?: Approval<Take>;
  authorizeTakeover?: Approval<Takeover>;
  authorizeRelease?: Approval<Release>;
}

export interface ClaudePairedDeps {
  capture: ClaudeCaptureDeps;
  managed: ManagedReaderDeps;
  codex: CodexInstallationReader;
}

const CHANGED = { ok: false, reason: "cannot verify this Claude entry and installed writer pair, preserve the reservation" } as const;
const DENIED = { ok: false, reason: "refresh the reservation and authorize this exact claim operation" } as const;

type Workspace = Pick<NativeWorkspace, "snapshot" | "claudeProcesses">;

export function currentClaudeWriter(receipt: ClaudeEntryReceipt, project: WriterProjectEvidence, workspace: Workspace) {
  return currentWriter(receipt, project, workspace, []);
}

export async function currentClaudeWithPeers(receipt: ClaudeEntryReceipt, project: WriterProjectEvidence, workspace: Workspace,
  installations: readonly WriterInstallation[], catalog?: CodexInstallationReader) {
  if (currentClaudeWriter(receipt, project, workspace)) return true;
  const peers = await codexPeers(project, workspace.snapshot, installations, catalog);
  return !!peers?.length && currentWriter(receipt, project, workspace, peers);
}

function currentWriter(receipt: ClaudeEntryReceipt, project: WriterProjectEvidence,
  { snapshot, claudeProcesses }: Workspace, peers: NonNullable<Awaited<ReturnType<typeof codexPeers>>>): boolean {
  const { ref, cwd, pid, procStart, assetsAtEntry, kind, selectionId } = receipt;
  const key = sessionKey(ref);
  if (kind !== "claude-entry" || !selectionId || !sameSource(ref.source, CLAUDE_CODE_SOURCE)
    || project.currentPath !== cwd || snapshot.sessions.length > 400
    || !isDeepStrictEqual(claudeProcesses.get(key), { pid, procStart })
    || snapshot.sessions.find(row => sameSession(row.ref, ref))?.status !== "busy") return false;

  const entry = { kind, selectionId, revisionAtLoad: assetsAtEntry.revision };
  const participants = writerParticipation({ ...project, own: ref, snapshot, hosts: [
    { source: CLAUDE_CODE_SOURCE, cwd, state: "complete", sessions: [{ ref, cwd, loaded: [entry] }] },
    { source: LOCAL_CODEX, cwd, state: "complete", sessions: peers },
  ] });
  return participants.ok && participants.value.size === 1 + peers.length && participants.value.get(key) === cwd
    && peers.every(peer => participants.value.get(sessionKey(peer.ref)) === peer.cwd);
}

type Readers = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];

export async function initialProject(receipt: ClaudeEntryReceipt, readers: Readers): Promise<Result<WriterProjectEvidence>> {
  const { cwd, ref } = receipt;
  const refuseInitEvidence = async () => CHANGED;
  const inventory = managedWriterPort(refuseInitEvidence, {
    runner: systemRunner, sessions: async () => ({ ok: true, value: readers }),
  });
  const bound = await inventory.sessions(cwd, "claude");
  if (!bound.ok) return bound;
  const initial = await inventory.readProject(cwd, ref, readers.initial, AbortSignal.timeout(15_000));
  const workspace = { snapshot: readers.initial, claudeProcesses: readers.initialClaudeProcesses };
  return initial.ok && currentClaudeWriter(receipt, initial.value, workspace) ? initial : CHANGED;
}

export function matchesClaudeClaim(receipt: ClaudeEntryReceipt, project: WriterProjectEvidence,
  originKey: string, operation: Operation): boolean {
  const { holder, documents, remoteDocuments } = project;
  const target = (claim: Pick<Target, "spec" | "phase">) => claim.spec === operation.spec && claim.phase === operation.phase;
  const locals = documents.filter(doc => target(doc.claim));
  const remotes = remoteDocuments.filter(doc => target(doc.document.claim));
  if (operation.action === "take") return !locals.length && !remotes.length;
  const [local] = locals;
  const [remote] = remotes;
  if (locals.length > 1 || remotes.length !== 1 || !remote || !validHolder(remote.holder)) return false;
  const { claim, record } = remote.document;
  const { claimGeneration } = record;
  if (record.schemaVersion !== 1 || !validHolder(record.holder) || !sameHolder(record.holder, remote.holder)
    || typeof claimGeneration !== "string" || !claimGeneration || claimGeneration !== claimGeneration.trim()) return false;
  if (operation.action !== "preview" && (operation.expected.originKey !== originKey
    || !isDeepStrictEqual(operation.expected.local, local) || !isDeepStrictEqual(operation.expected.remote, remote))) return false;
  if (local && (local.record.originKey !== originKey || !matchingMirror(local, remote, remote.holder))) return false;

  const mine = sameHolder(remote.holder, holder) && sameSession(claim.ref, receipt.ref);
  const action = operation.action === "preview" ? operation.for : operation.action;
  return action === "release" ? !!local && mine && claim.workspace === receipt.cwd : action === "takeover" && !mine;
}

async function approved<T>(scope: ApprovalScope<T>, authorize: Approval<T> | undefined) {
  const proposed = structuredClone(scope);
  const approval = await authorize?.(proposed);
  return approval?.ok === true && approval.value === true && isDeepStrictEqual(scope, proposed);
}

export async function runClaudePairedEntry(input: ClaudePairedEntry, deps?: ClaudePairedDeps): ReturnType<typeof runOwnershipEntry> {
  try {
    const { cwd } = input;
    const operation = structuredClone(input.operation);
    const take = input.authorizeTake?.bind(input);
    const takeover = input.authorizeTakeover?.bind(input);
    const release = input.authorizeRelease?.bind(input);
    if (!operation.generation) return DENIED;
    if (operation.action === "preview") {
      if (operation.for !== "release" && operation.for !== "takeover") return DENIED;
    } else if (operation.action === "take") {
      if (!take || "expected" in operation) return DENIED;
    } else if ((operation.action !== "release" && operation.action !== "takeover")
      || !operation.expected?.originKey || !operation.expected.remote
      || (operation.action === "release" ? !release || !operation.expected.local : !takeover)) return DENIED;

    const captured = await captureActiveClaude(AbortSignal.timeout(5_000), deps?.capture);
    if (!captured.ok) return captured;
    const { receipt, refresh } = captured.value;
    if (receipt.cwd !== cwd) return CHANGED;
    const { ref, common, assetsAtEntry: { root: claudeRoot, revision, version } } = receipt;
    const request = { source: LOCAL_CODEX, cwd, revision };
    const installed = configuredCodexInstallation();
    const catalog = () => deps ? readCodexInstallation(request, deps.codex) : installed(request);
    const first = await catalog();
    if (!first.ok || first.value.version !== version) return CHANGED;
    const codexRoot = first.value.root;

    return await runOwnershipEntry({ cwd, runtime: "claude", claudeRoot, codexRoot, revision, operation }, async () => {
      const native = await managedReaders(cwd, "claude", deps?.managed);
      if (!native.ok) return native;
      const readers = native.value;
      if (readers.common !== common || !sameSession(readers.own, ref)) return CHANGED;
      let project: WriterProjectEvidence | undefined;

      const read: Readers["read"] = async () => {
        const locked = project && operation.action !== "preview" ? operation : undefined;
        if (!project) {
          const initial = await initialProject(receipt, readers);
          if (!initial.ok) return initial;
          project = initial.value;
          const origin = claimOriginKey(gitAt(cwd, systemRunner));
          if (!origin.ok || !origin.value || !matchesClaudeClaim(receipt, project, origin.value, operation)) return DENIED;
          const scope = { receipt, codexRoot, holder: project.holder, originKey: origin.value };
          if (operation.action === "take" && !await approved({ ...scope, operation }, take)) return DENIED;
          if (operation.action === "takeover" && !await approved({ ...scope, operation }, takeover)) return DENIED;
          if (operation.action === "release" && !await approved({ ...scope, operation }, release)) return DENIED;
        }

        const board = await readers.read();
        if (!board.ok) return board;
        const baseline = project;
        const check = (workspace: NativeWorkspace) => {
          const current = refreshProject(common, baseline, workspace, board.value, locked);
          const key = sessionKey(ref);
          const start = baseline.startDirs.get(key);
          return current && current.startDirs.get(key) === start
            && (!start || current.physicalDirectories.get(start) === baseline.physicalDirectories.get(start))
            && currentClaudeWriter(receipt, current, workspace);
        };
        if (!check(board.value)) return CHANGED;
        const latest = await catalog();
        if (!latest.ok || !isDeepStrictEqual(first.value, latest.value)) return CHANGED;
        const active = await refresh(AbortSignal.timeout(5_000));
        if (!active.ok || !isDeepStrictEqual(receipt, active.value)) return CHANGED;
        const workspace = await readers.refreshWorkspace();
        if (!workspace.ok || !check(workspace.value)) return CHANGED;
        return board;
      };
      return { ok: true, value: { ...readers, read } };
    });
  } catch {
    return CHANGED;
  }
}
