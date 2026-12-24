import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { connectProbeRpc, type ProbeRpc } from "./probe-rpc";

// Codex's server on this computer. Every read and every start goes through it.

type Observe = Parameters<typeof connectProbeRpc>[1];

export async function connectDaemon(timeoutMs?: number, observe?: Observe, disconnected?: () => void): Promise<Result<ProbeRpc>> {
  const daemon = await localDaemon(systemAsyncRunner);
  return daemon.ok ? connectSocket(daemon.value.socketPath, observe, disconnected, timeoutMs) : daemon;
}

export function connectSocket(socketPath: string, observe: Observe = () => {}, disconnected?: () => void, timeoutMs = 15_000) {
  return connectProbeRpc({
    url: "ws+unix://" + socketPath, expectedHome: join(homedir(), ".codex"), timeoutMs, experimentalApi: true,
  }, observe, disconnected);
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

function localSocket(path: unknown): path is string {
  return typeof path === "string" && isAbsolute(path) && normalize(path) === path && !path.endsWith("/")
    && !Array.from(path).some(c => c < " ") && !/[:?#%\\]/.test(path);
}

function reportedVersion(value: unknown): value is string {
  return typeof value === "string" && Bun.semver.satisfies(value, ">=0.0.0");
}
