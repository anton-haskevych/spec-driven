import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import type { ClaimRequest } from "../../claims/managed";
import { gitAt } from "../../core/git";
import { systemRunner } from "../../core/run";
import { isRecent } from "../../sessions/list";
import { loadProtectedWorkspaces } from "../../workspaces/list";
import { sessionKey, sourceKey } from "../identity";
import type { SessionRef } from "../sessions";
import { writerParticipation } from "../writer-participation";
import type { NativeWorkspace } from "./managed";
import type { WriterProjectEvidence, WriterSourceEvidence } from "./writer-pair";
import { directories, nativeScope } from "./writer-project";
import { unchangedLocalWriters } from "./writer-project-local";

type Board = Pick<RuntimeBoardInputs, "documents" | "remoteDocuments" | "sessionDocs">;

export function unchangedClaims(project: WriterProjectEvidence, board: Omit<Board, "sessionDocs">, locked?: ClaimRequest) {
  if (!board.remoteDocuments || !isDeepStrictEqual(project.documents, board.documents)) return false;
  // The claim store independently verifies the locked ref before and after its own push.
  const other = (rows: WriterProjectEvidence["remoteDocuments"]) => !locked ? rows
    : rows.filter(({ document: { claim } }) => claim.spec !== locked.spec || claim.phase !== locked.phase);
  return isDeepStrictEqual(other(project.remoteDocuments), other(board.remoteDocuments));
}

export function refreshProject(common: string, project: WriterProjectEvidence, { snapshot, startDirs }: NativeWorkspace,
  board?: Board, locked?: ClaimRequest) {
  if (!unchangedLocalWriters(common, project, locked) || (board && !unchangedClaims(project, board, locked))) return;
  const trees = loadProtectedWorkspaces(gitAt(project.currentPath, systemRunner));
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
