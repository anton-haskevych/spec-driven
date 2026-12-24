import { afterEach, describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectProbeRpc, type ConnectionOptions } from "../runtime/codex/probe-rpc";
import { createTree, type Tree } from "./tree";

let tree: Tree;
const cleanup: (() => void)[] = [];
const connect = (options: ConnectionOptions) => connectProbeRpc({ ...options, expectedHome: join(homedir(), ".codex") }, () => {});
afterEach(() => { cleanup.splice(0).forEach((stop) => stop()); tree?.cleanup(); });

function endpoint(reply: (request: Record<string, unknown>) => unknown): { url: string; calls: Record<string, unknown>[] } {
  tree = createTree("runtime-ws-");
  const calls: Record<string, unknown>[] = [];
  const socket = join(tree.root, "rpc.sock");
  const server = Bun.serve({
    unix: socket,
    fetch(request, server) {
      return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 });
    },
    websocket: {
      message(ws, message) {
        const request = JSON.parse(String(message));
        calls.push(request);
        const response = reply(request);
        if (response !== undefined) ws.send(typeof response === "string" ? response : JSON.stringify(response));
      },
    },
  });
  cleanup.push(() => server.stop(true));
  return { url: `ws+unix://${socket}`, calls };
}

const successful = (r: Record<string, unknown>) => r.id === undefined ? undefined : { id: r.id, result: r.method === "initialize" ? { userAgent: "codex/0.177.1", codexHome: join(homedir(), ".codex") } : { data: ["own"], nextCursor: null } };

describe("the connection to the Codex server", () => {
  test("uses Unix HTTP Upgrade, initialize/initialized and correlated results", async () => {
    const server = endpoint(successful);
    const connected = await connect({ url: server.url, timeoutMs: 500 });
    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    cleanup.push(connected.value.close);
    expect(await connected.value.request("thread/loaded/list", { limit: 1 })).toEqual({ ok: true, value: { data: ["own"], nextCursor: null } });
    expect(server.calls.map((r) => r.method)).toEqual(["initialize", "initialized", "thread/loaded/list"]);
    expect(server.calls[0]?.params).toMatchObject({ clientInfo: { name: "spec-driven-capability-probe", version: "1" } });
  });

  test.each([{}, { codexHome: "/different" }, { codexHome: "relative" }])("refuses missing or foreign initialized home %p", async (result) => {
    const server = endpoint((r) => r.id === undefined ? undefined : { id: r.id, result });
    const connected = await connect({ url: server.url, timeoutMs: 500 });
    if (connected.ok) cleanup.push(connected.value.close);
    expect(connected.ok).toBe(false);
    expect(server.calls.some((r) => r.method === "thread/loaded/list")).toBe(false);
  });

  test("returns typed failures on malformed data and lost connection", async () => {
    const server = endpoint((r) => r.method === "initialize" ? successful(r) : r.id === undefined ? undefined : "{half");
    const connected = await connect({ url: server.url, timeoutMs: 500 });
    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    cleanup.push(connected.value.close);
    expect(await connected.value.request("thread/read", { threadId: "own" })).toEqual({ ok: false, reason: "invalid Codex RPC frame" });
    expect((await connected.value.request("thread/read", {})).ok).toBe(false);
  });

  test("RPC errors never become empty success", async () => {
    const server = endpoint((r) => r.method === "initialize" ? successful(r) : r.id === undefined ? undefined : { id: r.id, error: { code: -32601, message: "unsupported" } });
    const connected = await connect({ url: server.url, timeoutMs: 500 });
    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    cleanup.push(connected.value.close);
    expect(await connected.value.request("thread/read", {})).toEqual({ ok: false, reason: "Codex RPC error -32601" });
  });

  test("a silent peer times out rather than reporting empty success", async () => {
    const server = endpoint(() => undefined);
    expect(await connect({ url: server.url, timeoutMs: 30 })).toMatchObject({
      ok: false, reason: expect.stringMatching(/initialize.*[0-9]+ ms/),
    });
    expect(await connect({ url: server.url + "-absent", timeoutMs: 500 })).toMatchObject({
      ok: false, reason: expect.stringMatching(/socket open.*[0-9]+ ms/),
    });
  });

  test("unsupported network endpoints and invalid bounds refuse before connection", async () => {
    expect((await connect({ url: "ws://public.example/rpc", timeoutMs: 500 })).ok).toBe(false);
    expect((await connect({ url: "ws+unix:///unused", timeoutMs: 0 })).ok).toBe(false);
  });
});
