import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import type { ClaimRequest } from "../../claims/managed";
import { gitAt } from "../../core/git";
import { systemRunner, type Runner } from "../../core/run";
import { isRecent } from "../../sessions/list";
import { loadProtectedWorkspaces } from "../../workspaces/list";
import { sameSource, sessionKey, sourceKey } from "../identity";
import type { SessionRef } from "../sessions";
import { unchangedWriterOrigin } from "../writer-state";
import { writerParticipation, writerRequirements } from "../writer-participation";
import type { NativeWorkspace } from "./managed";
import { writerRound, type ProjectWriterPort, type WriterPairPort, type WriterProjectEvidence, type WriterSourceEvidence } from "./writer-pair";
import { directories, nativeScope, originWriters } from "./writer-project";
import { unchangedLocalWriters } from "./writer-project-local";

type Board = Pick<RuntimeBoardInputs, "documents" | "remoteDocuments" | "sessionDocs">;

export function unchangedClaims(project: WriterProjectEvidence, board: Omit<Board, "sessionDocs">, locked?: ClaimRequest) {
  if (!board.remoteDocuments || !isDeepStrictEqual(project.documents, board.documents)) return false;
  // The claim store independently verifies the locked ref before and after its own push.
  const other = (rows: WriterProjectEvidence["remoteDocuments"]) => !locked ? rows
    : rows.filter(({ document: { claim } }) => claim.spec !== locked.spec || claim.phase !== locked.phase);
  return isDeepStrictEqual(other(project.remoteDocuments), other(board.remoteDocuments));
}

export function refreshProject(common: string, project: WriterProjectEvidence, workspace: NativeWorkspace,
  board?: Board, locked?: ClaimRequest) {
  return localProject(common, project, workspace, { board, locked, runner: systemRunner });
}

function localProject(common: string, project: WriterProjectEvidence, { snapshot, startDirs }: NativeWorkspace,
  { board, locked, runner }: { board?: Board; locked?: ClaimRequest; runner: Runner }) {
  if (!unchangedLocalWriters(common, project, locked) || (board && !unchangedClaims(project, board, locked))) return;
  const trees = loadProtectedWorkspaces(gitAt(project.currentPath, runner));
  const physicalDirectories = directories(snapshot, startDirs);
  if (!physicalDirectories || !trees.ok) return;
  const live = nativeScope(snapshot).sessions;
  const now = new Date();
  const registrations = board?.sessionDocs.filter(doc => live.has(sessionKey(doc.ref)) || isRecent(doc, now)) ?? [];
  return {
    ...project, physicalDirectories, startDirs, protectedWorkspaces: trees.value,
    activeRegistrations: [...project.activeRegistrations, ...registrations],
  };
}

export function writerPin(own: SessionRef, project: WriterProjectEvidence, hosts: readonly WriterSourceEvidence[],
  { snapshot, claudeProcesses }: Pick<NativeWorkspace, "snapshot" | "claudeProcesses">) {
  const selected = writerParticipation({ ...project, own, hosts, snapshot });
  if (!selected.ok) return;
  const { sessions } = nativeScope(snapshot);
  const installations = new Map(hosts.map(({ source, installations }) => [sourceKey(source), installations]));
  const writers = new Map<string, object>();
  for (const host of hosts) {
    for (const { ref, loaded, cwd } of host.sessions) {
      const key = sessionKey(ref);
      if (!selected.value.has(key)) continue;
      const process = claudeProcesses.get(key);
      if (ref.source.runtime === "claude" && !process) return;
      const start = project.startDirs.get(key);
      writers.set(key, {
        loaded, process, session: sessions.get(key), physical: project.physicalDirectories.get(cwd),
        start, initial: start && project.physicalDirectories.get(start),
      });
    }
  }
  return { installations, writers };
}

export function leasedProject(common: string, project: WriterProjectEvidence, workspace: NativeWorkspace,
  scope: { board?: Board; locked?: ClaimRequest; runner: Runner }) {
  const { runner } = scope;
  const current = localProject(common, project, workspace, scope);
  if (!current) return;
  const git = gitAt(project.currentPath, runner);
  const remote = originWriters(git, workspace.snapshot.sessions);
  if (!remote.ok || !unchangedWriterOrigin(git, remote.expected)
    || !unchangedClaims(current, { documents: current.documents, remoteDocuments: remote.remoteDocuments }, scope.locked)) return;
  const actors = [...current.activeRegistrations, ...remote.activeRegistrations];
  const unique = new Map(actors.map(actor => [JSON.stringify([actor.host, sessionKey(actor.ref)]), actor]));
  return { ...current, activeRegistrations: [...unique.values()] };
}

export async function leasedWriterHosts(
  reader: WriterPairPort["readHost"] & Partial<Pick<ProjectWriterPort, "prepareHost">>,
  context: { cwd: string; own: SessionRef; snapshot: NativeWorkspace["snapshot"] },
  inventory: () => WriterProjectEvidence | undefined,
  current?: () => Promise<boolean>,
) {
  const signal = AbortSignal.timeout(10_000);
  const expired = Promise.withResolvers<undefined>();
  signal.addEventListener("abort", () => expired.resolve(undefined), { once: true });
  const prepareHost = reader.prepareHost;
  if (!("prepareHost" in reader)) {
    return Promise.race([atomicRound(reader, structuredClone(context), inventory, { signal, current }), expired.promise]);
  }
  if (!prepareHost) return;
  const port = {
    prepareHost: prepareHost.bind(reader),
    async readProject() {
      const value = inventory();
      return value ? { ok: true, value } as const : { ok: false, reason: "writer inventory changed" } as const;
    },
  };
  const round = await Promise.race([writerRound(port, { ...structuredClone(context), signal }, current), expired.promise]);
  if (round?.project && !signal.aborted) return { hosts: round.hosts, project: round.project };
}

async function atomicRound(read: WriterPairPort["readHost"],
  { own, snapshot, cwd }: Parameters<typeof leasedWriterHosts>[1],
  inventory: () => WriterProjectEvidence | undefined, { signal, current }: { signal: AbortSignal; current?: () => Promise<boolean> }) {
  const project = structuredClone(inventory());
  if (!project || project.currentPath !== cwd || !writerRequirements({ ...project, own, snapshot }, snapshot.coverage).ok) return;
  if ((current && !await current()) || signal.aborted) return;
  const results = await Promise.all(snapshot.coverage.map(async ({ source }) => {
    const result = await read(cwd, { ...source }, signal);
    if (result.ok && sameSource(source, result.value.source)) return structuredClone(result.value);
  }));
  const hosts = results.filter(host => host !== undefined);
  if (signal.aborted || hosts.length !== 2) return;
  const latest = inventory();
  // An atomic read may observe a newly resumed chat. The caller pins it against fresh occupancy.
  if (!latest || !isDeepStrictEqual(project, latest)) return;
  return { hosts, project: latest };
}
