import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { matchingMirror } from "../../claims/managed-owner";
import { sameHolder, type Holder } from "../../claims/remote-payload";
import { claimFile } from "../../claims/store";
import { stateDirIn } from "../../core/git";
import type { Runner } from "../../core/run";
import { sameSession, sameSource } from "../identity";
import type { SessionSnapshot } from "../sessions";
import type { InstalledCycleRequest } from "./installed-cycle";
import type { managedReaders, NativeWorkspace } from "./managed";
import { refreshProject, unchangedClaims, writerPin } from "./paired-operations-scope";
import type { WriterPair, WriterPairPort, WriterProjectEvidence } from "./writer-pair";
import { managedWriterPort, nativeScope } from "./writer-project";

type Binding = {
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

function claimProgress({ request, selection, holder, common }: Binding) {
  const { action, target: { spec, phase, branch } } = request;
  const acquiring = action === "execute" || action === "confirm" || action === "sync";
  const releasing = action === "handoff" || action === "sync";
  const pending = [...(acquiring ? ["take", "mirror"] : []), ...(releasing ? ["release", "remove"] : [])];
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
    if (board && !unchangedClaims(project, board)) {
      const { documents, remoteDocuments } = board;
      if (!remoteDocuments || !isDeepStrictEqual(other(project), other({ documents, remoteDocuments }))) return;
      if (documents.filter(row => target(row.claim)).length > 1
        || remoteDocuments.filter(row => target(row.document.claim)).length > 1) return;
      const oldLocal = project.documents.find(row => target(row.claim));
      const oldRemote = project.remoteDocuments.find(row => target(row.document.claim));
      const local = documents.find(row => target(row.claim));
      const remote = remoteDocuments.find(row => target(row.document.claim));
      const step = pending.shift();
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
    if (board) readOnce = true;
    return refreshProject(common, project, workspace, board, locked);
  };
}

async function readHosts({ selection, request }: Binding, read: Ports["readHost"], snapshot: SessionSnapshot) {
  const { own, cwd, revision, selectionId } = selection;
  const signal = AbortSignal.timeout(10_000);
  if (snapshot.coverage.length !== 2 || snapshot.coverage.some(row => row.state !== "complete")) throw Error(changed.reason);
  const rows = await Promise.all(snapshot.coverage.map(async ({ source }) => {
    const result = await read(cwd, { ...source }, signal);
    if (!result.ok || signal.aborted || !sameSource(result.value.source, source)) throw Error(changed.reason);
    const host = result.value;
    const root = source.runtime === "claude" ? selection.claudeRoot : selection.codexRoot;
    const [plugin] = host.installations;
    if (host.installations.length !== 1 || !plugin?.enabled || plugin.root !== root) throw Error(changed.reason);
    if (sameSource(source, own.source)) {
      const loaded = host.sessions.find(row => sameSession(row.ref, own))?.loaded;
      const entry = loaded && loaded !== "not-participating" && loaded.length === 1 && loaded[0];
      if (!entry || !("selectionId" in entry) || entry.selectionId !== selectionId
        || entry.path !== request.executionPath || entry.revisionAtLoad !== revision) throw Error(changed.reason);
    }
    return structuredClone(host);
  }));
  return rows;
}

export function cycleReaders(binding: Binding, ports: Ports): typeof managedReaders {
  const { selection, holder, common } = binding;
  const { own } = selection;
  const advance = claimProgress(binding);
  let project: WriterProjectEvidence | undefined;
  let expected: ReturnType<typeof writerPin>;
  return async (cwd, runtime) => {
    if (cwd !== selection.cwd || runtime !== selection.runtime) return changed;
    const observed = await ports.native(cwd, runtime);
    if (!observed.ok) return changed;
    const native = observed.value;
    if (!sameSession(native.own, own) || !sameHolder(native.holder, holder) || native.common !== common) return changed;
    if (!project) {
      const discovery = managedWriterPort(ports.readHost, { runner: ports.runner, sessions: async () => observed });
      const sessions = await discovery.sessions(cwd, runtime);
      if (!sessions.ok) return changed;
      const initial = await discovery.readProject(cwd, own, native.initial, AbortSignal.timeout(15_000));
      if (!initial.ok) return changed;
      project = initial.value;
    }
    async function current(snapshot: SessionSnapshot, board?: RuntimeBoardInputs) {
      if (!await ports.current()) return false;
      const fresh = await native.refreshWorkspace();
      if (!project || !fresh.ok || !isDeepStrictEqual(nativeScope(snapshot), nativeScope(fresh.value.snapshot))) return false;
      const workspace = fresh.value;
      const caller = workspace.snapshot.sessions.find(row => sameSession(row.ref, own));
      if (caller?.cwd !== cwd || caller.status !== "busy" || caller.attention || caller.parent || caller.continuation) return false;
      const hosts = await readHosts(binding, ports.readHost, snapshot);
      const next = advance(project, workspace, board);
      const pin = next && writerPin(own, next, hosts, workspace);
      if (!pin || (expected && !isDeepStrictEqual(expected, pin))) return false;
      project = next;
      expected = pin;
      return true;
    }
    if (!await current(native.initial)) return changed;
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
    } };
  };
}
