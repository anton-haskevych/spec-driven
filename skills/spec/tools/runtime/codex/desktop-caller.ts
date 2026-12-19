import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { systemRunner } from "../../core/run";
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
    || !isRecord(thread.status) || thread.status.type !== "notLoaded" || typeof thread.path !== "string"
    || typeof thread.updatedAt !== "number" || !Number.isSafeInteger(thread.updatedAt)) return;
  const changed = new Date(thread.updatedAt * 1000);
  const file = relative(join(home, "sessions"), thread.path);
  if (!Number.isFinite(changed.getTime()) || !/^\d{4}\/\d\d\/\d\d\/rollout-[^/]+\.jsonl$/.test(file)
    || !basename(file).endsWith("-" + id + ".jsonl") || !open(thread.path)) return;
  return { ref: { source: LOCAL_CODEX, id }, cwd, status: "busy", observedAt,
    changedAt: changed.toISOString(), changedFrom: "updatedAt" };
}

// Inspect only our direct caller and (for a shell command) its parent.
// No history contents, process arguments or unrelated descriptors are read.
function appServer() {
  let pid = process.ppid;
  for (let depth = 0; depth < 2 && pid > 1; depth++) {
    const row = systemRunner.run(["/bin/ps", "-p", String(pid), "-o", "ppid=,comm="], { timeoutMs: 1000 });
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
      && /^a[uw]$/m.test(file.stdout) && appServer() === pid;
  } catch { return false; }
}

export async function callingDesktop(rpc: ReadOnlyRpc, id: string, project: string, observedAt: string) {
  const env = process.env;
  if (process.platform !== "darwin" || env.CODEX_HOME || env.CODEX_THREAD_ID !== id || env.CODEX_SESSION_ID !== id
    || !env.CODEX_VERSION || !env.CODEX_TOOL_CALL_ID?.startsWith("exec-")) return;
  const pid = appServer();
  if (!pid) return;
  const result = await rpc.request("thread/read", { threadId: id, includeTurns: false });
  if (!result.ok || !isRecord(result.value) || !isRecord(result.value.thread)) return;
  const thread = result.value.thread;
  const cwd = thread.cwd === process.cwd() ? process.cwd() : project;
  const call = { id, cwd, home: join(homedir(), ".codex"), observedAt };
  return desktopCaller(thread, call, path => openInCaller(pid, path));
}
