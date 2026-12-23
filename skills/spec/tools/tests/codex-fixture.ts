import type { CodexEntryDeps } from "../runtime/codex/entry";
import { probeCodex } from "../runtime/codex/probe";
import type { ReadOnlyRpc } from "../runtime/codex/transport";
import { asyncStubRunner } from "./stub-runner";

export function fixtureObserver(threads: Record<string, unknown>, calls: string[]): CodexEntryDeps["observe"] {
  return async (input) => {
    const rpc: ReadOnlyRpc = { close() { calls.push("close"); }, async request(method, params) {
      calls.push(method);
      return { ok: true, value: method === "thread/loaded/list" ? { data: Object.keys(threads), nextCursor: null }
        : threads[String(params.threadId)] };
    } };
    return probeCodex(input, { observedAt: "now", connect: async () => ({ ok: true, value: rpc }),
      runner: asyncStubRunner([[ ["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify({
        status: "running", socketPath: "/fixture/daemon.sock", cliVersion: "0.167.0", appServerVersion: "0.167.0",
      }) } ]]),
    });
  };
}

export function nativeThread(id: string, cwd: string, parentThreadId?: string) {
  return { thread: {
    id, cwd, updatedAt: 1794225600, status: { type: "idle" }, parentThreadId: parentThreadId ?? null,
    forkedFromId: parentThreadId ?? null, threadSource: parentThreadId ? "subagent" : "user",
    source: parentThreadId ? { subAgent: { thread_spawn: { parent_thread_id: parentThreadId } } } : "vscode",
  } };
}

