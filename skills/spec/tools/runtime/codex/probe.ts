import type { CandidateAssets } from "./candidate";
import { publicationSelection, readSelection, rememberSelection, reportedVersion } from "./daemon-selection";
import { desktopObservation, type DesktopHost } from "./desktop-caller";
import { isAbsolute, normalize } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { AsyncRunner } from "../../core/run";
import { systemAsyncRunner } from "../../core/run";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { type CapabilityOutcome, unverifiedManagedCapabilities } from "../capabilities";
import type { SessionSnapshot, SourceRef } from "../sessions";
import { readSession, scanLoaded, type ScanResult } from "./scan";
import { connectReadOnly } from "./transport";

export const missingCaller = "Thread absent from the configured daemon and no live Desktop caller matched this project";

export interface ProbeRequest {
  callerOnly?: true;
  publication?: CandidateAssets;
  source: SourceRef & { runtime: "codex" };
  mode: "local-daemon" | "no-daemon" | "remote" | "cloud" | "alternate-home";
  threadId?: string;
  desktopProject?: string;
  cwd: string;
}

interface ProbeDeps {
  desktop?: DesktopHost;
  select?: typeof publicationSelection;
  runner: AsyncRunner;
  connect: typeof connectReadOnly;
  observedAt: string;
}

export interface ProbeReport {
  discovery: CapabilityOutcome;
  desktopProject?: string;
  managed: CapabilityOutcome[];
  endpoint?: string;
  snapshot: SessionSnapshot;
  pages: number;
}

interface LocalDaemon {
  socketPath: string;
  cliVersion: string;
  appServerVersion: string;
}

export async function localDaemon(runner: AsyncRunner): Promise<Result<LocalDaemon>> {
  const start = performance.now();
  const version = await runner.run(["codex", "app-server", "daemon", "version"], { timeoutMs: 3000, boundOutput: true });
  const command = "codex app-server daemon version";
  const elapsed = Math.round(performance.now() - start) + " ms";
  if (version.timeoutStage) return { ok: false, reason: command + " · " + version.timeoutStage + " timed out after " + elapsed };
  if (version.code !== 0) return { ok: false, reason: command + " exited " + version.code + " after " + elapsed };
  const daemon = parseJson(version.stdout);
  if (!isRecord(daemon)) return { ok: false, reason: command + " returned invalid JSON" };
  if (daemon.status !== "running") return { ok: false, reason: command + " did not report a running daemon" };
  if (!localSocket(daemon.socketPath)) return { ok: false, reason: command + " returned an invalid socket path" };
  if (!reportedVersion(daemon.cliVersion) || !reportedVersion(daemon.appServerVersion)) {
    return { ok: false, reason: "invalid Codex CLI or app-server version evidence" };
  }
  const { socketPath, cliVersion, appServerVersion } = daemon;
  return { ok: true, value: { socketPath, cliVersion, appServerVersion } };
}

export async function probeCodex(request: ProbeRequest, deps: ProbeDeps): Promise<ProbeReport> {
  const refusal = requestRefusal(request);
  if (refusal) return unavailable(request, refusal.state, refusal.reason);
  const source = request.publication && request.callerOnly
    ? (deps.select ?? publicationSelection)(request.publication) : undefined;
  const cached = source && readSelection(source);
  const configured = cached ? { ok: true as const, value: cached } : await localDaemon(deps.runner);
  if (!configured.ok) return unavailable(request, "unavailable", configured.reason);
  const daemon = configured.value;
  if (source && !source.current()) return unavailable(request, "unavailable", "Codex selection changed during discovery");
  const connected = await deps.connect({ url: `ws+unix://${daemon.socketPath}`, timeoutMs: 3000 });
  if (!connected.ok) return unavailable(request, "unavailable", connected.reason);
  try {
    if (source && !source.current()) return unavailable(request, "unavailable", "Codex selection changed during connection");
    const observation = request.threadId && request.desktopProject
      ? desktopObservation(request.threadId, request.desktopProject, deps.observedAt, deps.desktop) : undefined;
    let scan: ScanResult;
    if (request.callerOnly && request.threadId) {
      const caller = await readSession(connected.value, request.source, request.threadId, deps.observedAt, observation?.begin);
      if (!caller.ok) return unavailable(request, "unavailable", caller.reason);
      scan = { pages: 0, snapshot: { sessions: caller.value ? [caller.value] : [], coverage: [] } };
    } else scan = await scanLoaded(connected.value, request.source, deps.observedAt, undefined, observation?.begin);
    if (scan.reason) return { ...unavailable(request, "unavailable", scan.reason), snapshot: scan.snapshot, pages: scan.pages };
    const own = scan.snapshot.sessions.find((s) => s.ref.id === request.threadId);
    const desktop = !own ? await observation?.resolve(connected.value) : undefined;
    const moved = own && own.cwd !== request.cwd && own.cwd === request.desktopProject;
    if (!desktop && !moved && (!own || own.cwd !== request.cwd)) {
      if (!own && request.desktopProject) return {
        ...unavailable(request, "unverified", missingCaller),
        snapshot: scan.snapshot, pages: scan.pages,
      };
      return { ...unavailable(request, "unverified", "current native thread ID/cwd not correlated"), snapshot: scan.snapshot, pages: scan.pages };
    }
    if (source && !source.current()) return unavailable(request, "unavailable", "Codex selection changed during verification");
    if (source && !cached) rememberSelection(source, daemon);
    return {
      discovery: { source: request.source, capability: "session-discovery", state: "observed", reason: `CLI ${daemon.cliVersion} · app-server ${daemon.appServerVersion} · ${daemon.socketPath} · ` +
        (request.callerOnly ? "initiating thread verified" : `${scan.pages} page(s), ${scan.snapshot.sessions.length} loaded, initiating thread verified`) +
        (desktop ? " · Desktop caller in " + desktop.cwd : "") },
      endpoint: daemon.socketPath, managed: unverifiedManagedCapabilities(request.source), pages: scan.pages,
      snapshot: desktop ? { ...scan.snapshot, sessions: [...scan.snapshot.sessions, desktop] } : scan.snapshot,
      ...(desktop && { desktopProject: desktop.cwd }), ...(moved && { desktopProject: own.cwd }),
    };
  } finally { connected.value.close(); }
}

function localSocket(path: unknown): path is string {
  return typeof path === "string" && isAbsolute(path) && normalize(path) === path && !path.endsWith("/")
    && !Array.from(path).some(c => c < " ") && !/[:?#%\\]/.test(path);
}

function requestRefusal(request: ProbeRequest): Pick<CapabilityOutcome, "state" | "reason"> | undefined {
  if (request.mode !== "local-daemon") return { state: "unsupported", reason: `${request.mode} coverage not proved` };
  if (!request.threadId || !request.source.key || !isAbsolute(request.cwd)) return { state: "unverified", reason: "native thread identity, source key and absolute cwd required" };
  return undefined;
}

function unavailable(request: ProbeRequest, state: CapabilityOutcome["state"], reason: string): ProbeReport {
  return {
    discovery: { source: request.source, capability: "session-discovery", state, reason },
    managed: unverifiedManagedCapabilities(request.source), pages: 0,
    snapshot: { sessions: [], coverage: [{ source: request.source, state: "unavailable", reason }] },
  };
}

if (import.meta.main) {
  const report = await probeCodex({
    source: { runtime: "codex", key: "configured-local-daemon" },
    mode: process.env.CODEX_HOME ? "alternate-home" : "local-daemon",
    threadId: process.env.CODEX_THREAD_ID,
    cwd: process.cwd(), desktopProject: process.cwd(),
  }, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: new Date().toISOString() });
  console.log(JSON.stringify({ discovery: report.discovery, managed: report.managed, pages: report.pages, sessions: report.snapshot.sessions.length, coverage: report.snapshot.coverage }, null, 2));
  process.exitCode = report.discovery.state === "observed" ? 0 : 1;
}
