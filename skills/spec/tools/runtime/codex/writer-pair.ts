import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { RuntimeId, SessionRef, SessionSnapshot, SourceRef } from "../sessions";
import { writerParticipation, type WriterParticipationInput } from "../writer-participation";
import { ALIASES } from "./invocation";
import { managedReaders } from "./managed";
import { installedPair, type OwnershipEntryRequest } from "./ownership-entry";

type LoadedWriter = { kind: "claude-init" | "claude-entry" | "codex-skill"; path: string; revisionAtLoad: string };

export interface WriterSourceEvidence {
  source: SourceRef;
  cwd: string;
  state: "complete" | "partial" | "unsupported";
  installations: readonly { id: string; root: string; version: string; enabled: boolean }[];
  sessions: readonly { ref: SessionRef; cwd: string; loaded: "not-participating" | readonly LoadedWriter[] }[];
}

interface NativeSessions {
  own: SessionRef;
  initial: SessionSnapshot;
  refreshSessions(): Promise<Result<SessionSnapshot>>;
}

export type WriterProjectEvidence = Omit<WriterParticipationInput, "own" | "snapshot" | "hosts">;

export interface WriterPairPort {
  // A fresh disk catalog cannot attest the package a resumed session actually loaded.
  readHost(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<WriterSourceEvidence>>;
  readProject?(cwd: string, own: SessionRef, snapshot: SessionSnapshot, signal: AbortSignal): Promise<Result<WriterProjectEvidence>>;
  sessions?(cwd: string, runtime: RuntimeId): Promise<Result<NativeSessions>>;
}

export type WriterPair = Omit<OwnershipEntryRequest, "operation"> & { own: SessionRef };
const sources = [CLAUDE_CODE_SOURCE, LOCAL_CODEX];
const UNKNOWN = { ok: false, reason: "verify both native installations and live session selections before mixed use" } as const;
const CHANGED = { ok: false, reason: "writer evidence changed or incompatible; preserve work and restart older spec sessions" } as const;
const MAX_SESSIONS = 400;

function selectedFrom(source: SourceRef, root: string, loaded: LoadedWriter): boolean {
  if (source.runtime === "claude") return (loaded.kind === "claude-init" || loaded.kind === "claude-entry") && loaded.path === root;
  return loaded.kind === "codex-skill" && ["skills/spec/SKILL.md", ...ALIASES.keys()].some((file) => loaded.path === join(root, file));
}

function liveDirectories(snapshot: SessionSnapshot, own: SessionRef, cwd: string) {
  const { sessions, coverage } = snapshot;
  if (coverage.length !== sources.length || !sources.every((source) =>
    coverage.some((row) => sameSource(source, row.source) && row.state === "complete"))) return;
  const paths = new Map<string, string>();
  for (const session of sessions) {
    const { ref, parent, continuation } = session;
    const key = sessionKey(ref);
    if (!ref.id || ref.id.trim() !== ref.id || paths.has(key) || !isAbsolute(session.cwd)
      || !sources.some((source) => sameSource(source, ref.source))) return;
    if (sameSession(own, ref) && (parent || continuation || session.cwd !== cwd)) return;
    paths.set(key, session.cwd);
  }
  if (paths.has(sessionKey(own))) return paths;
}

function hostSelection(host: WriterSourceEvidence, own: SessionRef, paths: ReadonlyMap<string, string>) {
  const [plugin] = host.installations;
  if (host.installations.length !== 1 || !plugin || plugin.enabled !== true || !isAbsolute(plugin.root)
    || !/^spec-driven@[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(plugin.id) || host.sessions.length > paths.size) return;
  const selections = new Map<string, { cwd: string; selected?: LoadedWriter }>();
  let revision: string | undefined;
  for (const { ref, cwd, loaded } of host.sessions) {
    const key = sessionKey(ref);
    if (!sameSource(ref.source, host.source) || paths.get(key) !== cwd || !paths.has(key) || selections.has(key)) return;
    if (loaded === "not-participating") {
      if (sameSession(ref, own)) return;
      selections.set(key, { cwd });
      continue;
    }
    const [selection] = loaded;
    if (loaded.length !== 1 || !selection || (selection.kind === "claude-entry" && sameSession(ref, own))
      || !selectedFrom(host.source, plugin.root, selection)
      || !/^sha256:[a-f0-9]{64}$/.test(selection.revisionAtLoad)) return;
    revision ??= selection.revisionAtLoad;
    if (revision !== selection.revisionAtLoad) return;
    selections.set(key, { cwd, selected: selection });
  }
  return { plugin, revision, selections };
}

async function observe(cwd: string, own: SessionRef, native: SessionSnapshot, port: WriterPairPort, signal: AbortSignal) {
  if (signal.aborted || native.sessions.length > MAX_SESSIONS) return;
  const snapshot = structuredClone(native);
  const paths = liveDirectories(snapshot, own, cwd);
  if (!paths) return;
  const read = async (source: SourceRef) => {
    const result = await port.readHost(cwd, { ...source }, signal);
    if (!result.ok || signal.aborted) return;
    const host = result.value;
    if (host.state !== "complete" || host.cwd !== cwd || !sameSource(host.source, source) || host.sessions.length > paths.size) return;
    return structuredClone(host);
  };
  const [claudeHost, codexHost] = await Promise.all([read(CLAUDE_CODE_SOURCE), read(LOCAL_CODEX)]);
  if (!claudeHost || !codexHost || signal.aborted) return;
  let selected: ReadonlyMap<string, string> = paths;
  let scope;
  if (port.readProject) {
    const project = await port.readProject(cwd, structuredClone(own), structuredClone(snapshot), signal);
    if (!project.ok || project.value.currentPath !== cwd || signal.aborted) return;
    const writers = writerParticipation({ ...project.value, own, snapshot, hosts: [claudeHost, codexHost] });
    if (!writers.ok) return;
    selected = writers.value;
    for (const host of [claudeHost, codexHost]) {
      host.sessions = host.sessions.filter(({ ref }) => selected.has(sessionKey(ref)));
    }
    const { holder, protectedWorkspaces } = project.value;
    scope = { holder: structuredClone(holder), roots: protectedWorkspaces.map(({ path }) => path).sort() };
  }
  const claude = hostSelection(claudeHost, own, selected);
  const codex = hostSelection(codexHost, own, selected);
  const revision = claude?.revision ?? codex?.revision;
  if (!claude || !codex || !revision || selected.size !== claude.selections.size + codex.selections.size
    || claude.plugin.version !== codex.plugin.version
    || (codex.revision && codex.revision !== revision)) return;
  return { claude, codex, revision, scope };
}

async function discover(cwd: string, runtime: RuntimeId, port: WriterPairPort, signal: AbortSignal): Promise<Result<WriterPair>> {
  if (signal.aborted || !isAbsolute(cwd) || realpathSync(cwd) !== cwd) return UNKNOWN;
  const native = await (port.sessions ?? managedReaders)(cwd, runtime);
  if (!native.ok || signal.aborted) return UNKNOWN;
  const own = structuredClone(native.value.own);
  if (own.source.runtime !== runtime) return UNKNOWN;
  const first = await observe(cwd, own, native.value.initial, port, signal);
  if (!first) return UNKNOWN;
  const latest = await native.value.refreshSessions();
  if (!latest.ok || signal.aborted || !sameSession(own, native.value.own)) return CHANGED;
  const current = await observe(cwd, own, latest.value, port, signal);
  if (!current || !isDeepStrictEqual(first, current)) return CHANGED;
  const pair = { cwd, runtime, own, claudeRoot: current.claude.plugin.root, codexRoot: current.codex.plugin.root, revision: current.revision };
  const checked = installedPair(pair);
  if (!checked.ok || checked.value.some(({ candidate }) => candidate.version !== current.claude.plugin.version)) return CHANGED;
  return { ok: true, value: pair };
}

export async function discoverWriterPair(cwd: string, runtime: RuntimeId, port: WriterPairPort,
  cancel?: AbortSignal): Promise<Result<WriterPair>> {
  const deadline = AbortSignal.timeout(15_000);
  const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
  const expired = Promise.withResolvers<typeof UNKNOWN>();
  const abort = () => expired.resolve(UNKNOWN);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([discover(cwd, runtime, port, signal), expired.promise]);
  } catch {
    return UNKNOWN;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
