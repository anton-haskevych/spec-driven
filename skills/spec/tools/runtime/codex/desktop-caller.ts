import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX, type RuntimeSession } from "../sessions";
import { nativeRoot } from "./decode";
import type { ReadOnlyRpc } from "./transport";

interface Call {
  id: string;
  cwd: string;
  home: string;
  observedAt: string;
}

// Desktop runs its own app server. The daemon can identify the thread in
// the same local catalog, but only the calling app can establish liveness.
export function desktopCaller(thread: unknown, call: Call, open: (path: string) => boolean): RuntimeSession | undefined {
  const { id, cwd, home, observedAt } = call;
  // cliVersion records the creator. A resumed thread can have a different live writer.
  if (!isRecord(thread) || thread.id !== id || thread.sessionId !== id || thread.source !== "vscode"
    || !nativeRoot(thread) || thread.ephemeral !== false || thread.cwd !== cwd
    || typeof thread.cliVersion !== "string" || !/^\d+\.\d+\.\d+\b/.test(thread.cliVersion)
    || !isRecord(thread.status) || thread.status.type !== "notLoaded" || "activeFlags" in thread.status || typeof thread.path !== "string"
    || typeof thread.updatedAt !== "number" || !Number.isSafeInteger(thread.updatedAt)) return;
  const changed = new Date(thread.updatedAt * 1000);
  const file = relative(join(home, "sessions"), thread.path);
  // Desktop can append a segment UUID to the same thread's next rollout.
  const rollout = basename(file, ".jsonl").replace(/_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, "");
  if (!Number.isFinite(changed.getTime()) || !/^\d{4}\/\d\d\/\d\d\/rollout-[^/]+\.jsonl$/.test(file)
    || !rollout.endsWith("-" + id) || !open(thread.path)) return;
  return { ref: { source: LOCAL_CODEX, id }, cwd, status: "busy", observedAt,
    changedAt: changed.toISOString(), changedFrom: "updatedAt" };
}

// A pipeline can add subshells. Stop at the first non-shell parent.
export function appServer(pid = process.ppid, runner: Runner = systemRunner) {
  const seen = new Set<number>();
  while (pid > 1 && !seen.has(pid)) {
    seen.add(pid);
    const row = runner.run(["/bin/ps", "-p", String(pid), "-o", "ppid=,comm="], { timeoutMs: 1000 });
    const match = /^(\d+)\s+(.+)$/.exec(row.stdout.trim());
    if (row.code || row.stderr || !match) return;
    const command = match[2];
    if (command && /^\/Applications\/(ChatGPT|Codex)\.app\/Contents\/Resources\/(codex-cli\/CodexCLI\.app\/Contents\/MacOS\/)?codex$/.test(command)) return pid;
    if (!command || !["/bin/sh", "/bin/bash", "/bin/zsh"].includes(command)) return;
    pid = Number(match[1]);
  }
}

function openInCaller(pid: number, path: string) {
  try {
    if (realpathSync.native(path) !== path) return false;
    const file = systemRunner.run(["/usr/sbin/lsof", "-nP", "-a", "-p", String(pid), "-Ffa", path], { timeoutMs: 1500 });
    return file.code === 0 && !file.stderr && file.stdout.startsWith("p" + pid + "\n")
      && /^a[uw]$/m.test(file.stdout);
  } catch { return false; }
}

export interface DesktopHost {
  home: string;
  parent(): number | undefined;
  open(pid: number, path: string): boolean;
}

function desktopHost(id: string): DesktopHost | undefined {
  const env = process.env;
  if (process.platform !== "darwin" || env.CODEX_HOME || env.CODEX_THREAD_ID !== id || env.CODEX_SESSION_ID !== id
    || !env.CODEX_VERSION || !env.CODEX_TOOL_CALL_ID?.startsWith("exec-")) return;
  return { home: join(homedir(), ".codex"), parent: appServer, open: openInCaller };
}

export function desktopObservation(id: string, project: string, observedAt: string, host = desktopHost(id)) {
  if (!host) return;
  const desktop = host;
  let attempted = false;
  let pid: number | undefined;
  let metadata: unknown;
  function begin(threadId: string) {
    if (threadId !== id || attempted) return;
    attempted = true;
    pid = desktop.parent();
    if (pid) return (value: unknown) => { metadata = value; };
  }
  async function resolve(rpc: ReadOnlyRpc) {
    if (!attempted) {
      const capture = begin(id);
      if (!capture) return;
      const result = await rpc.request("thread/read", { threadId: id, includeTurns: false });
      if (result.ok) capture(result.value);
    }
    const parent = pid;
    if (!parent || !isRecord(metadata) || !isRecord(metadata.thread)) return;
    const cwd = metadata.thread.cwd === process.cwd() ? process.cwd() : project;
    return desktopCaller(metadata.thread, { id, cwd, home: desktop.home, observedAt },
      path => desktop.open(parent, path) && desktop.parent() === parent);
  }
  return { begin, resolve };
}

export async function callingDesktop(rpc: ReadOnlyRpc, id: string, project: string, observedAt: string) {
  return desktopObservation(id, project, observedAt)?.resolve(rpc);
}
