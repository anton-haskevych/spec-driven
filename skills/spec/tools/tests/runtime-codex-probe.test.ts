import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { localDaemon, probeCodex, type ProbeRequest } from "../runtime/codex/probe";
import type { ReadOnlyRpc } from "../runtime/codex/transport";
import type { Result } from "../core/result";
import { nativeThread } from "./codex-fixture";
import { asyncStubRunner } from "./stub-runner";

interface Fixture {
  daemon: Record<string, unknown>;
  pages: Record<string, unknown>[];
  threads: Record<string, unknown>;
}
const fixture: Fixture = await Bun.file(join(import.meta.dir, "fixtures/codex-read-only.json")).json();
const request: ProbeRequest = { source: { runtime: "codex", key: "fixture-daemon" }, mode: "local-daemon", threadId: "own", cwd: "/work/assigned" };
const observedAt = "2026-11-09T04:00:00.000Z";

function setup(data: Fixture = fixture) {
  const runner = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(data.daemon) }]]);
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let connections = 0;
  let closed = 0;
  let page = 0;
  const rpc: ReadOnlyRpc = {
    async request(method, params): Promise<Result<unknown>> {
      calls.push({ method, params });
      if (method === "thread/loaded/list") return { ok: true, value: data.pages[page++] };
      if (method === "thread/read") return { ok: true, value: data.threads[String(params.threadId)] };
      throw new Error(`unexpected write ${method}`);
    },
    close: () => { closed++; },
  };
  const deps = { runner, connect: async () => { connections++; return { ok: true, value: rpc } as const; }, observedAt };
  return { deps, calls, connections: () => connections, closed: () => closed };
}

describe("read-only Codex capability probe", () => {
  test("an identity lookup reads only its caller and cannot certify complete inventory", async () => {
    const harness = setup({ ...fixture, pages: [] });
    const result = await probeCodex({ ...request, callerOnly: true }, harness.deps);
    expect(result.discovery.state).toBe("observed");
    expect(result.snapshot.sessions).toMatchObject([{ ref: { id: "own" }, attention: "approval" }]);
    expect(result.snapshot.coverage).toEqual([]);
    expect(harness.calls).toEqual([{ method: "thread/read", params: { threadId: "own", includeTurns: false } }]);
  });

  test("a listed peer unloading between pages cannot hide a healthy caller", async () => {
    const other = nativeThread("other", request.cwd).thread;
    const probe = (thread: object) => probeCodex(request,
      setup({ ...fixture, threads: { ...fixture.threads, other: { thread } } }).deps);
    const status = { type: "notLoaded" };
    const report = await probe({ ...other, status });
    expect(report.discovery.state).toBe("observed");
    expect(report.snapshot.sessions.map(s => s.ref.id)).toEqual(["own"]);
    expect(report.snapshot.coverage).toEqual([{ source: request.source, state: "complete" }]);
    for (const malformed of [{ ...other, id: "wrong", status }, { ...other, status, updatedAt: null },
      { ...other, status: { type: "future" } }, { ...other, status: { type: "active" } }]) {
      const held = await probe(malformed);
      expect(held.discovery.state).toBe("unavailable");
      expect(held.discovery.reason).toContain("thread other");
    }
    for (const callerOnly of [undefined, true] as const) {
      const own = { thread: { ...nativeThread("own", request.cwd).thread, status } };
      const absent = await probeCodex({ ...request, callerOnly }, setup({ ...fixture, threads: { ...fixture.threads, own } }).deps);
      expect(absent.discovery.state).not.toBe("observed");
    }
  });

  test("pages every loaded ID, correlates own ID/cwd and retains native attention", async () => {
    const harness = setup();
    const report = await probeCodex(request, harness.deps);
    expect(report.discovery.state).toBe("observed");
    expect(report.snapshot.coverage).toEqual([{ source: request.source, state: "complete" }]);
    expect(report.snapshot.sessions[1]).toMatchObject({
      ref: { source: request.source, id: "own" }, cwd: request.cwd, status: "busy", attention: "approval", observedAt,
    });
    expect(harness.calls).toEqual([
      { method: "thread/loaded/list", params: { limit: 100 } },
      { method: "thread/read", params: { threadId: "other", includeTurns: false } },
      { method: "thread/loaded/list", params: { limit: 100, cursor: "page-2" } },
      { method: "thread/read", params: { threadId: "own", includeTurns: false } },
    ]);
    expect(harness.closed()).toBe(1);
    expect(report.managed.map((c) => c.state)).toEqual(["unverified", "unverified", "unverified", "unverified"]);
  });

  test("unsupported environments and missing thread identity refuse before CLI/socket work", async () => {
    for (const mode of ["no-daemon", "remote", "cloud", "alternate-home"] as const) {
      const harness = setup();
      expect((await probeCodex({ ...request, mode }, harness.deps)).discovery.state).toBe("unsupported");
      expect(harness.deps.runner.calls).toEqual([]);
      expect(harness.connections()).toBe(0);
    }
    const harness = setup();
    expect((await probeCodex({ ...request, threadId: undefined }, harness.deps)).discovery.state).toBe("unverified");
    expect(harness.deps.runner.calls).toEqual([]);
  });

  test("compatible CLI and server upgrades are evidence only after fresh enumeration", async () => {
    const daemon = { ...fixture.daemon, cliVersion: "0.177.1", appServerVersion: "0.178.2" };
    const harness = setup({ ...fixture, daemon });
    const report = await probeCodex(request, harness.deps);
    expect(report.discovery.state).toBe("observed");
    expect(report.discovery.reason).toContain("0.177.1");
    expect(report.discovery.reason).toContain("0.178.2");
    expect(report.pages).toBe(2);
    expect(harness.closed()).toBe(1);
    expect(report.managed.every((item) => item.state === "unverified")).toBe(true);
  });

  test("invalid versions and ambiguous or undiscovered endpoints never connect", async () => {
    for (const daemon of [
      { ...fixture.daemon, appServerVersion: "unknown" }, { ...fixture.daemon, cliVersion: undefined },
      { ...fixture.daemon, socketPath: undefined }, { ...fixture.daemon, status: "stopped" },
      ...["relative", "/path/../socket", "/socket:other", "/socket?query", "/socket#fragment", "/"].map((socketPath) => ({ ...fixture.daemon, socketPath })),
    ]) {
      const harness = setup({ ...fixture, daemon });
      expect((await probeCodex(request, harness.deps)).discovery.state).not.toBe("observed");
      expect(harness.connections()).toBe(0);
    }
  });

  async function probeAfter200Threads(finalIds: string[]) {
    const ids = ["own", ...Array.from({ length: 199 }, (_, i) => `thread-${i + 2}`)];
    const threads = Object.fromEntries([...ids, ...finalIds].map((id) => [id, nativeThread(id, request.cwd)]));
    const harness = setup({ daemon: fixture.daemon, threads, pages: [
      { data: ids.slice(0, 100), nextCursor: "page-2" },
      { data: ids.slice(100), nextCursor: "page-3" },
      { data: finalIds, nextCursor: null },
    ] });
    const report = await probeCodex(request, harness.deps);
    const lists = harness.calls.filter((call) => call.method === "thread/loaded/list");
    const reads = harness.calls.filter((call) => call.method === "thread/read");
    expect(lists.map(({ params }) => params.cursor)).toEqual([undefined, "page-2", "page-3"]);
    expect(report.pages).toBe(3);
    expect(reads.map(({ params }) => params.threadId)).toEqual(ids);
    expect(report.snapshot.sessions.map((session) => session.ref.id)).toEqual(ids);
    return report;
  }

  test("completes discovery at exactly 200 loaded threads", async () => {
    const report = await probeAfter200Threads([]);
    expect(report.discovery.state).toBe("observed");
    expect(report.snapshot.coverage).toEqual([{ source: request.source, state: "complete" }]);
  });

  test("refuses before reading thread 201 and retains all 200 rows even with own ID known", async () => {
    const report = await probeAfter200Threads(["thread-201"]);
    const reason = "Codex discovery budget exhausted";
    expect(report.discovery).toMatchObject({ state: "unavailable", reason });
    expect(report.snapshot.coverage).toEqual([{ source: request.source, state: "unavailable", reason }]);
  });

  test("partial pages preserve healthy rows but never certify complete coverage", async () => {
    for (const pages of [
      [fixture.pages[0]!, { data: [], nextCursor: "page-2" }], [fixture.pages[0]!, { data: "invalid" }],
      [fixture.pages[0]!, { data: ["other", "own"], nextCursor: null }],
      [{ data: ["own"], nextCursor: "more" }, { data: [] }],
      [fixture.pages[0]!, ...Array.from({ length: 20 }, (_, i) => ({ data: [], nextCursor: String(i) }))],
    ]) {
      const harness = setup({ ...fixture, pages });
      const report = await probeCodex(request, harness.deps);
      expect(report.snapshot.sessions).toHaveLength(1);
      expect(report.snapshot.coverage[0]?.state).toBe("unavailable");
      expect(report.discovery.state).toBe("unavailable");
      expect(harness.closed()).toBe(1);
    }
  });

  test("missing own ID, cwd mismatch and unknown native states never enable ownership", async () => {
    for (const threads of [
      { ...fixture.threads, own: { thread: { id: "own", cwd: request.cwd, updatedAt: 1794196800, status: { type: "new-state" } } } },
      { ...fixture.threads, own: { thread: { id: "own", cwd: "/other", updatedAt: 1794196800, status: { type: "idle" } } } },
    ]) {
      const report = await probeCodex(request, setup({ ...fixture, threads }).deps);
      expect(report.discovery.state).not.toBe("observed");
      expect(report.managed.every((c) => c.state === "unverified")).toBe(true);
    }
    const report = await probeCodex(request, setup({ ...fixture, pages: [{ data: [], nextCursor: null }] }).deps);
    expect(report.discovery.state).toBe("unverified");
  });
});


test("only process expiry permits one fresh lookup under unchanged publication authority", async () => {
  for (const stage of ["process exit", "output drain"] as const) {
    for (const allowed of [false, true]) {
      const runner = asyncStubRunner([[["codex"], {
        code: 0, stdout: JSON.stringify(fixture.daemon), timeoutStage: stage,
      }]]);
      const result = await localDaemon(runner, () => allowed);
      expect(result.ok).toBeFalse();
      expect(runner.calls).toHaveLength(stage === "process exit" && allowed ? 2 : 1);
    }
  }
});
