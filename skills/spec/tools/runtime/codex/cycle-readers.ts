import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { matchingMirror } from "../../claims/managed-owner";
import { sameHolder, type Holder } from "../../claims/remote-payload";
import { claimFile } from "../../claims/store";
import { stateDirIn } from "../../core/git";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { SessionRef, SessionSnapshot } from "../sessions";
import type { InstalledCycleRequest } from "./installed-cycle";
import type { managedReaders, NativeWorkspace } from "./managed";
import { leasedProject, leasedWriterHosts, unchangedClaims, writerPin } from "./paired-operations-scope";
import type { WriterPair, WriterPairPort, WriterProjectEvidence, WriterSourceEvidence } from "./writer-pair";
import { managedWriterPort, nativeScope } from "./writer-project";

type Binding = {
  recoveringRelease?: boolean;
  request: Pick<InstalledCycleRequest, "target" | "executionPath"> & { action: InstalledCycleRequest["action"] | "update" | "feedback" };
  selection: WriterPair & { selectionId: string };
  common: string;
  holder: Holder;
};

interface Ports {
  readHost: WriterPairPort["readHost"];
  native: typeof managedReaders;
  runner: Runner;
  current(): Promise<boolean>;
}

const changed = { ok: false, reason: "installed cycle selection changed; preserve work and reconcile ownership" } as const;

function claimProgress({ request, selection, holder, common, recoveringRelease }: Binding, runner: Runner) {
  const { action, target: { spec, phase, branch } } = request;
  const acquiring = action === "execute" || action === "confirm" || action === "sync";
  const releasing = action === "handoff" || action === "sync";
  const pending = [...(acquiring ? ["take", "mirror"] : []), ...(releasing ? ["release", "remove"] : [])];
  // Recovery starts after the atomic remote change. Only the original local mirror may disappear.
  if (action === "handoff" && recoveringRelease) pending.shift();
  const lock = claimFile(stateDirIn(common, "claims"), spec, phase) + ".lock";
  const target = (claim: { spec: string; phase: string }) => claim.spec === spec && claim.phase === phase;
  const other = (project: Pick<WriterProjectEvidence, "documents" | "remoteDocuments">) => ({
    local: project.documents.filter(row => !target(row.claim)),
    remote: project.remoteDocuments.filter(row => !target(row.document.claim)),
  });
  let readOnce = false;
  return (project: WriterProjectEvidence, workspace: NativeWorkspace, board?: RuntimeBoardInputs) => {
    const locked = board && readOnce && pending.length > 0 && lstatSync(lock, { throwIfNoEntry: false })?.isFile()
      ? { action: "take", spec, phase } as const : undefined;
    const advancing = board && !unchangedClaims(project, board);
    if (advancing && board) {
      const { documents, remoteDocuments } = board;
      if (!remoteDocuments || !isDeepStrictEqual(other(project), other({ documents, remoteDocuments }))) return;
      if (documents.filter(row => target(row.claim)).length > 1
        || remoteDocuments.filter(row => target(row.document.claim)).length > 1) return;
      const oldLocal = project.documents.find(row => target(row.claim));
      const oldRemote = project.remoteDocuments.find(row => target(row.document.claim));
      const local = documents.find(row => target(row.claim));
      const remote = remoteDocuments.find(row => target(row.document.claim));
      const step = pending[0];
      if (step === "take") {
        if (!locked || oldLocal || oldRemote || local || !remote || !sameHolder(remote.holder, holder)) return;
        const { claim } = remote.document;
        if (!sameSession(claim.ref, selection.own) || claim.workspace !== selection.cwd || claim.branch !== branch) return;
      } else if (step === "mirror") {
        if (locked || oldLocal || !local || !remote || !isDeepStrictEqual(oldRemote, remote)
          || !matchingMirror(local, remote, holder)) return;
      } else if (step === "release") {
        if (!locked || !oldLocal || !oldRemote || remote || !isDeepStrictEqual(oldLocal, local)
          || oldLocal.claim.workspace !== selection.cwd || oldLocal.claim.branch !== branch
          || !sameSession(oldLocal.claim.ref, selection.own) || !matchingMirror(oldLocal, oldRemote, holder)) return;
      } else if (step !== "remove" || locked || !oldLocal || oldRemote || local || remote) return;
      project = { ...project, documents, remoteDocuments };
    }
    return {
      inventory: () => leasedProject(common, project, workspace, { board, locked, runner }),
      accept() {
        if (advancing) pending.shift();
        if (board) readOnce = true;
      },
    };
  };
}

function matchingHosts({ selection, request }: Binding, hosts: readonly WriterSourceEvidence[]) {
  const { own, revision, selectionId } = selection;
  for (const host of hosts) {
    const { source } = host;
    const root = source.runtime === "claude" ? selection.claudeRoot : selection.codexRoot;
    const [plugin] = host.installations;
    if (host.installations.length !== 1 || !plugin?.enabled || plugin.root !== root) return false;
    if (sameSource(source, own.source)) {
      const loaded = host.sessions.find(row => sameSession(row.ref, own))?.loaded;
      const entry = loaded && loaded !== "not-participating" && loaded.length === 1 && loaded[0];
      if (!entry || !("selectionId" in entry) || entry.selectionId !== selectionId
        || entry.path !== request.executionPath || entry.revisionAtLoad !== revision) return false;
    }
  }
  return true;
}

function externalDirectory(path: string, roots: readonly { path: string }[]) {
  const contains = (dir: string, child: string) => dir === sep || child === dir || child.startsWith(dir + sep);
  return isAbsolute(path) && lstatSync(path).isDirectory() && realpathSync.native(path) === path
    && roots.every(root => !contains(root.path, path) && !contains(path, root.path));
}

export function cycleSessionChanges(own: SessionRef, project: WriterProjectEvidence, before: SessionSnapshot, fresh: NativeWorkspace) {
  const a = nativeScope(before);
  const b = nativeScope(fresh.snapshot);
  if (isDeepStrictEqual(a, b)) return [];
  if (!isDeepStrictEqual(a.coverage, b.coverage) || a.coverage.size !== before.coverage.length
    || b.coverage.size !== fresh.snapshot.coverage.length || before.coverage.some(c => c.state !== "complete")
    || a.sessions.size !== before.sessions.length || b.sessions.size !== fresh.snapshot.sessions.length
    || a.sessions.size !== b.sessions.size) return;
  const roots = project.protectedWorkspaces;
  if (!roots.some(r => r.path === project.currentPath)) return;
  const protectedIds = new Set([own, ...project.localJobs, ...project.documents.map(row => row.claim.ref),
    ...project.remoteDocuments.map(row => row.document.claim.ref), ...project.activeRegistrations.map(row => row.ref)].map(sessionKey));
  for (const row of before.sessions) {
    if (row.parent) protectedIds.add(sessionKey(row.parent));
    if (row.continuation) protectedIds.add(sessionKey(row.continuation));
  }
  const moved: string[] = [];
  try {
    if (roots.some(r => !externalDirectory(r.path, []))) return;
    for (const row of before.sessions) {
      const key = sessionKey(row.ref);
      const next = b.sessions.get(key);
      if (!next || !isDeepStrictEqual(next.parent, row.parent) || !isDeepStrictEqual(next.continuation, row.continuation)) return;
      if (row.cwd === next.cwd) continue;
      if (!sameSource(row.ref.source, LOCAL_CODEX) || protectedIds.has(key) || row.parent || row.continuation
        || project.startDirs.has(key) || fresh.startDirs.has(key) || project.physicalDirectories.get(row.cwd) !== row.cwd
        || !externalDirectory(row.cwd, roots) || !externalDirectory(next.cwd, roots)) return;
      moved.push(key);
    }
  } catch { return; }
  return moved;
}

type SessionMap = ReturnType<typeof nativeScope>["sessions"];

function checkedMoves(own: SessionRef, project: WriterProjectEvidence, snapshot: SessionSnapshot,
  { workspace, previous }: { workspace: NativeWorkspace; previous?: SessionMap }) {
  const moved = cycleSessionChanges(own, project, snapshot, workspace);
  if (!moved?.length) return moved;
  const before = nativeScope(snapshot);
  if (previous && moved.every(key => isDeepStrictEqual(previous.get(key), before.sessions.get(key)))) return moved;
}

type Native = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];

function checkedReaders(native: Native, current: (snapshot: SessionSnapshot, board?: RuntimeBoardInputs) => Promise<boolean>) {
  return { ok: true, value: {
    ...native,
    async read() {
      const result = await native.read();
      return result.ok && await current(result.value.snapshot, result.value) ? result : changed;
    },
    async refreshSessions() {
      const result = await native.refreshSessions();
      return result.ok && await current(result.value) ? result : changed;
    },
  } } as const;
}

export function cycleReaders(binding: Binding, ports: Ports): typeof managedReaders {
  const { selection, selection: { own }, holder, common } = binding;
  const advance = claimProgress(binding, ports.runner);
  let project: WriterProjectEvidence | undefined;
  let expected: ReturnType<typeof writerPin>;
  let previous: SessionMap | undefined;
  return async (cwd, runtime) => {
    if (cwd !== selection.cwd || runtime !== selection.runtime) return changed;
    const observed = await ports.native(cwd, runtime);
    if (!observed.ok) return changed;
    const native = observed.value;
    if (!sameSession(native.own, own) || !sameHolder(native.holder, holder) || native.common !== common) return changed;
    if (!project) {
      const discovery = managedWriterPort(ports.readHost, { runner: ports.runner, sessions: async () => observed });
      if (!(await discovery.sessions(cwd, runtime)).ok) return changed;
      const initial = await discovery.readProject(cwd, own, native.initial, AbortSignal.timeout(15_000));
      if (!initial.ok) return changed;
      project = initial.value;
    }
    async function current(snapshot: SessionSnapshot, board?: RuntimeBoardInputs) {
      const fresh = await native.refreshWorkspace();
      if (!project || !fresh.ok) return false;
      const workspace = fresh.value;
      const moved = checkedMoves(own, project, snapshot, { workspace, previous });
      if (!moved) return false;
      const caller = workspace.snapshot.sessions.find(row => sameSession(row.ref, own));
      if (caller?.cwd !== cwd || caller.status !== "busy" || caller.attention || caller.parent || caller.continuation) return false;
      const step = advance(project, workspace, board);
      if (!step) return false;
      const round = await leasedWriterHosts(ports.readHost, { cwd, own, snapshot: workspace.snapshot }, step.inventory, () => ports.current());
      if (!round || !matchingHosts(binding, round.hosts)) return false;
      const { hosts, project: next } = round;
      if (moved.length && (!isDeepStrictEqual(project.protectedWorkspaces, next.protectedWorkspaces)
        || hosts.some(host => host.sessions.some(row => moved.includes(sessionKey(row.ref))))
        || next.activeRegistrations.some(row => moved.includes(sessionKey(row.ref))))) return false;
      const pin = writerPin(own, next, hosts, workspace);
      if (!pin || (expected && !isDeepStrictEqual(expected, pin))) return false;
      step.accept();
      project = next;
      expected = pin;
      previous = nativeScope(workspace.snapshot).sessions;
      return true;
    }
    if (!await current(native.initial)) return changed;
    return checkedReaders(native, current);
  };
}
