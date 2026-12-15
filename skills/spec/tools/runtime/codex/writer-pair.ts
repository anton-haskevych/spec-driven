import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { RuntimeId, SessionRef, SessionSnapshot, SourceRef } from "../sessions";
import type { WriterContext } from "../writer-contract";
import { writerParticipation, writerRequirements, type WriterParticipationInput } from "../writer-participation";
import { ALIASES } from "./invocation";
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

type Completed = (project: WriterProjectEvidence, hosts: WriterSourceEvidence[], snapshot: SessionSnapshot) => boolean;

export interface WriterPairPort {
  // A fresh disk catalog cannot attest the package a resumed session actually loaded.
  readHost(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<WriterSourceEvidence>>;
  readProject?(cwd: string, own: SessionRef, snapshot: SessionSnapshot, signal: AbortSignal): Promise<Result<WriterProjectEvidence>>;
  sessions?(cwd: string, runtime: RuntimeId): Promise<Result<NativeSessions>>;
}

type Selections = Omit<WriterSourceEvidence, "installations">;
interface PreparedWriterHost {
  own: SessionRef;
  selections: Selections;
  readInstallation(): Promise<Result<WriterSourceEvidence>>;
}

export interface ProjectWriterPort extends Required<Pick<WriterPairPort, "sessions" | "readProject">> {
  prepareHost(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<PreparedWriterHost>>;
}

type RoundPort = WriterPairPort | Omit<ProjectWriterPort, "sessions">;
type Checks = { completed?: Completed; inspectCandidate?: WriterContext["inspectCandidate"] };
type Discovery = (WriterPairPort | ProjectWriterPort) & Checks;
interface Observation {
  cwd: string;
  own: SessionRef;
  snapshot: SessionSnapshot;
  signal: AbortSignal;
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

async function inventory(port: RoundPort, { cwd, own, snapshot, signal }: Observation) {
  const project = await port.readProject?.(cwd, structuredClone(own), structuredClone(snapshot), signal);
  if (project?.ok && project.value.currentPath === cwd && !signal.aborted) return structuredClone(project.value);
}

function participants({ own, snapshot }: Observation, project: WriterProjectEvidence, hosts: readonly Selections[]) {
  const writers = writerParticipation({ ...project, own, snapshot, hosts });
  if (!writers.ok) return;
  const roots = project.protectedWorkspaces.map(({ path }) => path).sort();
  return { selected: writers.value, scope: { holder: project.holder, roots } };
}

async function prepare(port: RoundPort, context: Observation) {
  const { cwd, signal } = context;
  if (!("prepareHost" in port)) {
    return { read: (source: SourceRef) => port.readHost(cwd, { ...source }, signal) };
  }
  const project = await inventory(port, context);
  if (!project || !writerRequirements({ ...project, own: context.own, snapshot: context.snapshot },
    sources.map(source => ({ source }))).ok) return;
  const receipts = async (source: SourceRef) => {
    const result = await port.prepareHost(cwd, { ...source }, signal);
    if (!result.ok || signal.aborted) return;
    const { own, selections, readInstallation } = result.value;
    if (!sameSession(context.own, own) || !sameSource(source, selections.source)
      || typeof readInstallation !== "function") return;
    return result.value;
  };
  const [claude, codex] = await Promise.all(sources.map(receipts));
  if (!claude || !codex || signal.aborted) return;
  const before = participants(context, project, [claude.selections, codex.selections]);
  if (!before) return;
  const hosts = { claude, codex };
  return { before, read: (source: SourceRef) => hosts[source.runtime].readInstallation() };
}

export async function writerRound(port: RoundPort, context: Observation, current?: () => Promise<boolean>) {
  const { cwd, own, snapshot, signal } = context;
  if (signal.aborted || snapshot.sessions.length > MAX_SESSIONS) return;
  const paths = liveDirectories(snapshot, own, cwd);
  if (!paths) return;
  const prepared = await prepare(port, context);
  if (!prepared || signal.aborted || (current && !await current())) return;
  const read = async (source: SourceRef) => {
    if (signal.aborted) return;
    const result = await prepared.read(source);
    if (!result.ok || signal.aborted) return;
    const host = result.value;
    if (host.state !== "complete" || host.cwd !== cwd || !sameSource(host.source, source) || host.sessions.length > paths.size) return;
    return structuredClone(host);
  };
  const [claudeHost, codexHost] = await Promise.all([read(CLAUDE_CODE_SOURCE), read(LOCAL_CODEX)]);
  if (!claudeHost || !codexHost || signal.aborted) return;
  let selected: ReadonlyMap<string, string> = paths;
  let scope;
  let project;
  if (port.readProject || prepared.before) {
    project = await inventory(port, context);
    if (!project) return;
    const after = participants(context, project, [claudeHost, codexHost]);
    if (!after || (prepared.before && !isDeepStrictEqual(prepared.before, after))) return;
    ({ selected, scope } = after);
  }
  return { hosts: [claudeHost, codexHost] as const, selected, scope, project };
}

async function observe(port: Discovery, context: Observation) {
  const round = await writerRound(port, context);
  if (!round) return;
  const { own, snapshot } = context;
  const { hosts: [claudeHost, codexHost], selected, scope, project } = round;
  if (project && port.completed && !port.completed(project, [claudeHost, codexHost], snapshot)) return;
  if (project) for (const host of [claudeHost, codexHost]) {
    host.sessions = host.sessions.filter(({ ref }) => selected.has(sessionKey(ref)));
  }
  const claude = hostSelection(claudeHost, own, selected);
  const codex = hostSelection(codexHost, own, selected);
  const revision = claude?.revision ?? codex?.revision;
  if (!claude || !codex || !revision || selected.size !== claude.selections.size + codex.selections.size
    || claude.plugin.version !== codex.plugin.version
    || (codex.revision && codex.revision !== revision)) return;
  return { claude, codex, revision, scope };
}

async function discover(cwd: string, runtime: RuntimeId, port: Discovery, signal: AbortSignal): Promise<Result<WriterPair>> {
  if (signal.aborted || !port.sessions || !isAbsolute(cwd) || realpathSync(cwd) !== cwd) return UNKNOWN;
  const native = await port.sessions(cwd, runtime);
  if (!native.ok || signal.aborted) return UNKNOWN;
  const own = structuredClone(native.value.own);
  if (own.source.runtime !== runtime) return UNKNOWN;
  const check = (snapshot: SessionSnapshot) => observe(port, { cwd, own, snapshot: structuredClone(snapshot), signal });
  const first = await check(native.value.initial);
  if (!first) return UNKNOWN;
  const latest = await native.value.refreshSessions();
  if (!latest.ok || signal.aborted || !sameSession(own, native.value.own)) return CHANGED;
  const current = await check(latest.value);
  if (!current || !isDeepStrictEqual(first, current)) return CHANGED;
  const pair = { cwd, runtime, own, claudeRoot: current.claude.plugin.root, codexRoot: current.codex.plugin.root, revision: current.revision };
  const checked = installedPair(pair, port.inspectCandidate);
  if (!checked.ok || checked.value.some(({ candidate }) => candidate.version !== current.claude.plugin.version)) return CHANGED;
  return { ok: true, value: pair };
}

export function discoverProjectWriterPair(cwd: string, runtime: RuntimeId, port: ProjectWriterPort & Checks, cancel?: AbortSignal) {
  if (typeof port.prepareHost !== "function" || typeof port.sessions !== "function"
    || typeof port.readProject !== "function") return Promise.resolve(UNKNOWN);
  return boundedDiscovery(cwd, runtime, {
    completed: port.completed, inspectCandidate: port.inspectCandidate,
    prepareHost: port.prepareHost.bind(port), sessions: port.sessions.bind(port), readProject: port.readProject.bind(port),
  }, cancel);
}

export function discoverWriterPair(cwd: string, runtime: RuntimeId, port: WriterPairPort & Checks, cancel?: AbortSignal) {
  const host: WriterPairPort["readHost"] & Partial<Pick<ProjectWriterPort, "prepareHost">> = port.readHost;
  if (typeof host !== "function") return Promise.resolve(UNKNOWN);
  if ("prepareHost" in host) {
    if (!port.sessions || !port.readProject || !host.prepareHost) return Promise.resolve(UNKNOWN);
    return discoverProjectWriterPair(cwd, runtime, {
      completed: port.completed, inspectCandidate: port.inspectCandidate,
      sessions: port.sessions.bind(port), readProject: port.readProject.bind(port), prepareHost: host.prepareHost.bind(host),
    }, cancel);
  }
  return boundedDiscovery(cwd, runtime, port, cancel);
}

async function boundedDiscovery(cwd: string, runtime: RuntimeId, port: Discovery,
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
