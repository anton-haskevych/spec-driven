import { realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { originClaimListing } from "../../claims/origin-claims";
import { validClaimSha } from "../../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../../claims/remote-payload";
import { decodeOriginClaimListing } from "../../claims/remote-read";
import { gitAt, type Git } from "../../core/git";
import { NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { isPlainObject } from "../../record/document";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../../record/layout";
import { recordLayout } from "../../record/view";
import { isRecent } from "../../sessions/list";
import { CLAUDE_CODE_SOURCE, readSessionDoc, sessionDocPath, type SessionActor } from "../../sessions/session-doc";
import { loadProtectedWorkspaces } from "../../workspaces/list";
import { sameSession, sessionKey, sourceKey } from "../identity";
import type { RuntimeId, SessionSnapshot } from "../sessions";
import { readAdvertisedBoard, unchangedWriterOrigin } from "../writer-state";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { writerRequirements } from "../writer-participation";
import { managedReaders } from "./managed";
import type { WriterPairPort, WriterProjectEvidence } from "./writer-pair";
import type { PendingReceiver } from "./held-receiver";
import { localWriters } from "./writer-project-local";

type Readers = Pick<Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"],
  "own" | "holder" | "common" | "initial" | "initialClaudeProcesses" | "refreshSessions" | "refreshWorkspace">;

interface WriterProjectDeps {
  runner: Runner;
  sessions(cwd: string, runtime: RuntimeId): Promise<Result<Readers>>;
}

const UNKNOWN = { ok: false, reason: "cannot verify current project writers" } as const;

export function nativeScope({ sessions, coverage }: SessionSnapshot) {
  return {
    coverage: new Map(coverage.map(row => [sourceKey(row.source), row.state])),
    sessions: new Map(sessions.map(({ ref, cwd, parent, continuation }) => [sessionKey(ref), { cwd, parent, continuation }])),
  };
}

function registrations(git: Git, tip: string, sessions: SessionSnapshot["sessions"]): Result<SessionActor[]> {
  const read = readAdvertisedBoard(git, tip);
  if (!read.ok) return read;
  const view = read.value;
  const layout = recordLayout(view);
  if (layout === undefined ? view.version(META_PATH) !== undefined : layout > RECORD_LAYOUT) return UNKNOWN;
  const live = new Set(sessions.map(row => sessionKey(row.ref)));
  const now = new Date();
  const actors: SessionActor[] = [];
  for (const path of view.paths()) {
    if (path === META_PATH) continue;
    const raw = view.doc(path);
    if (!isPlainObject(raw) || "version" in raw || "schemaVersion" in raw) return UNKNOWN;
    const doc = readSessionDoc(raw).doc;
    if (!doc || doc.host !== raw.host || /[\r\n\0]/.test(doc.host)
      || sessionDocPath(doc.ref) !== path || !Number.isFinite(Date.parse(doc.lastWriteAt))) return UNKNOWN;
    if (live.has(sessionKey(doc.ref)) || isRecent(doc, now)) actors.push({ ref: doc.ref, host: doc.host });
  }
  return { ok: true, value: actors };
}

export function originWriters(git: Git, sessions: SessionSnapshot["sessions"]) {
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!listing.ok) return listing;
  const claims = decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE);
  if (!claims.ok) return claims;
  const expected = claims.value.map(({ document: { claim }, sha }) => sha + "\t" + claimRef(claim.spec, claim.phase));
  const board = git.run(["ls-remote", "--refs", "origin", RECORD_REF], NETWORK);
  if (board.code !== 0 || board.stderr) return UNKNOWN;
  let activeRegistrations: SessionActor[] = [];
  if (board.stdout) {
    const tip = board.stdout.split("\t")[0];
    if (!tip || !validClaimSha(tip) || board.stdout !== tip + "\t" + RECORD_REF + "\n") return UNKNOWN;
    const actors = registrations(git, tip, sessions);
    if (!actors.ok) return actors;
    activeRegistrations = actors.value;
    expected.push(tip + "\t" + RECORD_REF);
  }
  return { ok: true, expected, remoteDocuments: claims.value, activeRegistrations } as const;
}

export function directories(snapshot: SessionSnapshot, starts: ReadonlyMap<string, string>) {
  const physical = new Map<string, string>();
  for (const path of [...snapshot.sessions.map(row => row.cwd), ...starts.values()]) {
    if (physical.has(path)) continue;
    if (!isAbsolute(path) || !statSync(path).isDirectory()) return;
    physical.set(path, realpathSync.native(path));
  }
  return physical;
}

async function project(git: Git, cwd: string, readers: Readers,
  { snapshot, signal, receiver }: { snapshot: SessionSnapshot; signal: AbortSignal; receiver?: PendingReceiver }):
  Promise<Result<WriterProjectEvidence>> {
  const fresh = await readers.refreshWorkspace();
  if (!fresh.ok || signal.aborted) return UNKNOWN;
  const { snapshot: current, startDirs, claudeProcesses } = fresh.value;
  if (current.sessions.length !== snapshot.sessions.length || current.coverage.length !== snapshot.coverage.length
    || current.coverage.some(row => row.state !== "complete") || !isDeepStrictEqual(nativeScope(current), nativeScope(snapshot))
    || !isDeepStrictEqual(claudeProcesses, readers.initialClaudeProcesses)) return UNKNOWN;
  if (receiver && (!receiver.active(current) || !receiver.pending())) return UNKNOWN;
  const { common, holder } = readers;
  const inventory = writerInventory(git, cwd, { common, holder, receiver, sessions: snapshot.sessions }, signal);
  if (!inventory.ok) return inventory;
  const physicalDirectories = directories(snapshot, startDirs);
  if (!physicalDirectories || signal.aborted) return UNKNOWN;
  return { ok: true, value: { ...inventory.value, physicalDirectories, startDirs } };
}

// Session paths and participation must be verified separately for each observation.
export type WriterInventory = Omit<WriterProjectEvidence, "physicalDirectories" | "startDirs">;
export function readWriterInventory(git: Git, cwd: string, readers: Pick<Readers, "common" | "holder">,
  sessions: SessionSnapshot["sessions"], signal: AbortSignal): Result<WriterInventory> {
  return writerInventory(git, cwd, { common: readers.common, holder: readers.holder, sessions }, signal);
}

type InventoryScope = Pick<Readers, "common" | "holder"> & Pick<SessionSnapshot, "sessions"> & { receiver?: PendingReceiver };

function writerInventory(git: Git, cwd: string, readers: InventoryScope, signal: AbortSignal): Result<WriterInventory> {
  const { sessions } = readers;
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value || signal.aborted) return UNKNOWN;
  const remote = originWriters(git, sessions);
  if (!remote.ok || signal.aborted) return UNKNOWN;
  if (!unchangedWriterOrigin(git, remote.expected) || !isDeepStrictEqual(origin, claimOriginKey(git))) return UNKNOWN;
  const trees = loadProtectedWorkspaces(git);
  if (!trees.ok || !trees.value.some(tree => tree.path === cwd)) return UNKNOWN;
  if (signal.aborted) return UNKNOWN;
  if (readers.receiver) {
    const { cwd: path, branch, commit } = readers.receiver.attempt.target;
    const matching = trees.value.filter(t => t.path === path || t.branch === branch);
    const [tree] = matching;
    if (matching.length !== 1 || !tree || tree.path !== path || tree.branch !== branch || tree.head !== commit
      || tree.isMain || tree.locked || tree.detached || tree.prunable) return UNKNOWN;
  }
  const local = localWriters(readers.common, readers.holder, origin.value, readers.receiver);
  if (!local.ok) return local;
  return { ok: true, value: {
    currentPath: cwd, holder: readers.holder, protectedWorkspaces: trees.value,
    activeRegistrations: remote.activeRegistrations, remoteDocuments: remote.remoteDocuments, ...local.value,
  } };
}

export function managedWriterPort(readHost: WriterPairPort["readHost"],
  deps: WriterProjectDeps = { runner: systemRunner, sessions: managedReaders }): Required<WriterPairPort> {
  let bound: { cwd: string; readers: Readers } | undefined;
  let started = false;
  return {
    readHost,
    async sessions(cwd, runtime) {
      if (started) return UNKNOWN;
      started = true;
      const native = await deps.sessions(cwd, runtime);
      if (native.ok) bound = { cwd, readers: native.value };
      return native;
    },
    async readProject(cwd, own, snapshot, signal) {
      try {
        if (!bound || bound.cwd !== cwd || !sameSession(own, bound.readers.own) || signal.aborted) return UNKNOWN;
        return await project(gitAt(cwd, deps.runner), cwd, bound.readers, { snapshot, signal });
      } catch {
        return UNKNOWN;
      }
    },
  };
}

export async function initialWriterProject(cwd: string, readers: Readers, runner: Runner = systemRunner, receiver?: PendingReceiver) {
  const { initial: snapshot, own } = readers;
  const sources = [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source }));
  if (snapshot.coverage.length !== 2 || snapshot.coverage.some(row => row.state !== "complete")) return UNKNOWN;
  const observed = await project(gitAt(cwd, runner), cwd, readers, { snapshot, signal: AbortSignal.timeout(15_000), receiver });
  if (!observed.ok || !writerRequirements({ ...observed.value, snapshot, own }, sources).ok) return UNKNOWN;
  return observed;
}
