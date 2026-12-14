import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";
import { asyncStubRunner } from "./stub-runner";

export function interactivePortFixture(cwd: string) {
  const endpoint = "/fixture/daemon.sock";
  const daemon = { status: "running", socketPath: endpoint, cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const runner = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]);
  const thread = { ...nativeThread("fresh", cwd).thread, ephemeral: false, turns: [] };
  const replies = new Map<string, unknown>([
    ["thread/loaded/list", { data: ["owner", "old"], nextCursor: null }],
    ["thread/start", { thread, cwd }],
    ["thread/name/set", {}],
    ["thread/read", { thread: { ...thread, name: "alpha resume 1" } }],
    ["turn/start", { turn: { id: "first", status: "inProgress" } }],
  ]);
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const events = { connections: 0, closed: 0, lose: "", after: (_method: string) => {} };
  const rpc: ProbeRpc = {
    async request(method, params) {
      calls.push({ method, params });
      const value = replies.get(method);
      events.after(method);
      if (events.lose === method) throw Error("reply lost");
      return { ok: true, value };
    },
    close() { events.closed++; },
  };
  const env: Record<string, string> = {};
  const native = { runner, env, async connect(path: string) {
    events.connections++;
    if (path !== endpoint) throw Error("wrong socket");
    return { ok: true as const, value: rpc };
  } };
  return { endpoint, native, events, calls, replies, thread };
}
