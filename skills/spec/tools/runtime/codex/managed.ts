import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { loadRuntimeBoardInputs, type RuntimeBoardInputs } from "../../board/load";
import { validHolder } from "../../claims/managed-owner";
import { claimOriginKey } from "../../claims/managed-store";
import { readHolder } from "../../claims/remote";
import type { Holder } from "../../claims/remote-payload";
import { readOriginClaims } from "../../claims/remote-read";
import type { Env } from "../../core/env";
import { checkoutPaths, gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { defaultClaudeHome, type StartDirs } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { procStartDirs } from "../../sessions/procfs";
import { managedClaude, type ClaudeObservation } from "../claude/managed";
import { claudeSnapshot } from "../claude/sessions";
import { sameSession } from "../identity";
import { readSessionSnapshot, type SessionReader } from "../read-sessions";
import { resolveIdentity } from "../resolve-identity";
import type { RuntimeId, SessionRef, SessionSnapshot } from "../sessions";
import { localDaemon } from "./probe";
import { codexSessionReader } from "./sessions";
import { connectReadOnly } from "./transport";

export interface ManagedReaderDeps {
  env: Env;
  runner: Runner;
  asyncRunner: AsyncRunner;
  connect: typeof connectReadOnly;
  claudeHome: string;
  startDirs: StartDirs;
}

interface Project {
  cwd: string;
  common: string;
  holder: Holder;
  origin: string;
}

export interface NativeWorkspace {
  snapshot: SessionSnapshot;
  startDirs: ReadonlyMap<string, string>;
  claudeProcesses: ClaudeObservation["processes"];
}

interface ManagedReaders {
  own: SessionRef;
  holder: Holder;
  initial: SessionSnapshot;
  initialStartDirs: NativeWorkspace["startDirs"];
  initialClaudeProcesses: ClaudeObservation["processes"];
  common: string;
  refreshWorkspace(): Promise<Result<NativeWorkspace>>;
  refreshSessions(): Promise<Result<SessionSnapshot>>;
  read(purpose?: "published-status"): Promise<Result<RuntimeBoardInputs & NativeWorkspace>>;
}

const sources = [LOCAL_CODEX, CLAUDE_CODE_SOURCE];

function projectAt(cwd: string, deps: ManagedReaderDeps): Result<Project> {
  const { env, runner, claudeHome } = deps;
  if (env.CODEX_HOME || (env.CLAUDE_CONFIG_DIR !== undefined && realpathSync(defaultClaudeHome(env)) !== realpathSync(claudeHome))) {
    return { ok: false, reason: "managed claims require the configured local homes" };
  }
  const git = gitAt(cwd, runner);
  const paths = checkoutPaths(git);
  if (!paths || realpathSync(cwd) !== cwd || realpathSync(paths.top) !== cwd) {
    return { ok: false, reason: "managed claims require the canonical checkout root" };
  }
  const holder = readHolder(git, hostname());
  if (!validHolder(holder)) return { ok: false, reason: "cannot verify claim holder" };
  const origin = claimOriginKey(git);
  if (!origin.ok) return origin;
  if (!origin.value) return { ok: false, reason: "managed board observations require origin" };
  return { ok: true, value: { cwd, common: realpathSync(paths.common), holder, origin: origin.value } };
}

function daemonReader(deps: ManagedReaderDeps): SessionReader {
  let endpoint: string | undefined;
  return codexSessionReader(LOCAL_CODEX, async () => {
    const daemon = await localDaemon(deps.asyncRunner);
    if (!daemon.ok) return daemon;
    endpoint ??= daemon.value.socketPath;
    if (daemon.value.socketPath !== endpoint) return { ok: false, reason: "configured Codex endpoint changed" };
    return deps.connect({ url: `ws+unix://${endpoint}`, timeoutMs: 3000 });
  });
}

function verifyInitiator(snapshot: SessionSnapshot, project: Project, own: SessionRef): Result<true> {
  const missing = snapshot.coverage.find((item) => item.state === "unavailable");
  if (missing) return { ok: false, reason: `${missing.source.runtime} coverage unavailable: ${missing.reason}` };
  const session = snapshot.sessions.find((item) => sameSession(item.ref, own));
  if (session?.cwd !== project.cwd) return { ok: false, reason: "initiating native session and checkout do not match" };
  return { ok: true, value: true };
}

function claudeReader(deps: ManagedReaderDeps, own: SessionRef) {
  const source = CLAUDE_CODE_SOURCE;
  const startDirs = new Map<string, string>();
  const claudeProcesses = new Map<string, { pid: number; procStart: string }>();
  const reader: SessionReader = { source, async read(at) {
    const verified = managedClaude(deps, own.source.runtime === "claude");
    if (!verified.ok) return claudeSnapshot(source, verified, at);
    const resolved = resolveIdentity({ env: deps.env, sources, binding: verified.value.binding });
    if (!resolved.ok || !sameSession(resolved.value, own)) {
      return claudeSnapshot(source, { ok: false, reason: "initiating session changed" }, at);
    }
    for (const [ref, dir] of verified.value.startDirs) startDirs.set(ref, dir);
    for (const [ref, proc] of verified.value.processes) claudeProcesses.set(ref, proc);
    return verified.value.reader.read(at);
  } };
  return { reader, startDirs, claudeProcesses };
}

async function readBoard(project: Project, own: SessionRef, daemon: SessionReader, deps: ManagedReaderDeps, purpose?: "published-status") {
  try {
    const { cwd, holder } = project;
    const { runner, asyncRunner } = deps;
    const current = projectAt(cwd, deps);
    if (!current.ok || !isDeepStrictEqual(current.value, project)) return changedProject();
    const { reader, startDirs, claudeProcesses } = claudeReader(deps, own);
    const board = await loadRuntimeBoardInputs(cwd, { local: false, purpose }, {
      runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE, readers: [daemon, reader],
      remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
    });
    if (!board.ok) return board;
    const checked = verifyInitiator(board.value.snapshot, project, own);
    if (!checked.ok) return checked;
    const latest = projectAt(cwd, deps);
    if (!latest.ok || !isDeepStrictEqual(latest.value, project) || board.value.currentPath !== cwd) return changedProject();
    return { ok: true, value: { ...board.value, startDirs, claudeProcesses } } as const;
  } catch {
    return { ok: false, reason: "cannot refresh managed claim evidence" } as const;
  }
}

async function refreshWorkspace(project: Project, own: SessionRef, daemon: SessionReader, deps: ManagedReaderDeps): Promise<Result<NativeWorkspace>> {
  const { reader, startDirs, claudeProcesses } = claudeReader(deps, own);
  const snapshot = await readSessionSnapshot([daemon, reader], new Date().toISOString());
  if (!snapshot.ok) return snapshot;
  const checked = verifyInitiator(snapshot.value, project, own);
  if (!checked.ok) return checked;
  const latest = projectAt(project.cwd, deps);
  if (!latest.ok || !isDeepStrictEqual(latest.value, project)) return changedProject();
  return { ok: true, value: { snapshot: snapshot.value, startDirs, claudeProcesses } };
}

function changedProject() {
  return { ok: false, reason: "managed checkout, holder, home or origin changed" } as const;
}

export async function managedReaders(cwd: string, runtime: RuntimeId, deps: ManagedReaderDeps = {
  env: process.env, runner: systemRunner, asyncRunner: systemAsyncRunner,
  connect: connectReadOnly, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
}): Promise<Result<ManagedReaders>> {
  try {
    const project = projectAt(cwd, deps);
    if (!project.ok) return project;
    const claude = managedClaude(deps, runtime === "claude");
    if (!claude.ok) return claude;
    const own = resolveIdentity({ env: deps.env, sources, binding: claude.value.binding });
    if (!own.ok) return own;
    if (own.value.source.runtime !== runtime) return { ok: false, reason: "unexpected initiating runtime" };
    const daemon = daemonReader(deps);
    const initial = await readSessionSnapshot([daemon, claude.value.reader], new Date().toISOString());
    if (!initial.ok) return initial;
    const verified = verifyInitiator(initial.value, project.value, own.value);
    if (!verified.ok) return verified;
    const refresh = () => refreshWorkspace(project.value, own.value, daemon, deps);
    return { ok: true, value: {
      own: own.value, holder: project.value.holder, initial: initial.value,
      common: project.value.common, initialStartDirs: claude.value.startDirs, initialClaudeProcesses: claude.value.processes,
      read: purpose => readBoard(project.value, own.value, daemon, deps, purpose),
      refreshWorkspace: refresh,
      async refreshSessions() {
        const result = await refresh();
        return result.ok ? { ok: true, value: result.value.snapshot } : result;
      },
    } };
  } catch {
    return { ok: false, reason: "cannot verify managed project or native sessions" };
  }
}
