import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { localDaemon } from "../runtime/codex/daemon";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { scanLoaded } from "../runtime/codex/scan";
import { nativeThread } from "./codex-fixture";
import { asyncStubRunner } from "./stub-runner";

interface Fixture {
  daemon: Record<string, unknown>;
  pages: Record<string, unknown>[];
  threads: Record<string, unknown>;
}
const fixture: Fixture = await Bun.file(join(import.meta.dir, "fixtures/codex-read-only.json")).json();
const source = { runtime: "codex", key: "fixture-daemon" } as const;
const cwd = "/work/assigned", observedAt = "2026-11-09T04:00:00.000Z";

async function scan(data: Partial<Fixture> = {}) {
  const { pages, threads } = { ...fixture, ...data };
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let page = 0;
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push({ method, params });
    return { ok: true, value: method === "thread/loaded/list" ? pages[page++] : threads[String(params.threadId)] };
  } };
  const { snapshot, reason } = await scanLoaded(rpc, source, observedAt);
  return { sessions: snapshot.sessions, ids: snapshot.sessions.map(({ ref }) => ref.id), coverage: snapshot.coverage[0], reason, calls,
    reads: calls.filter(({ method }) => method === "thread/read").map(({ params }) => params.threadId) };
}

describe("the threads Codex has loaded", () => {
  test("every page is read, and what a thread waits for is kept", async () => {
    const { sessions, coverage, calls } = await scan();
    expect(coverage).toEqual({ source, state: "complete" });
    expect(sessions[1]).toMatchObject({ ref: { source, id: "own" }, cwd, status: "busy", attention: "approval", observedAt });
    expect(calls).toEqual([
      { method: "thread/loaded/list", params: { limit: 100 } }, { method: "thread/read", params: { threadId: "other", includeTurns: false } },
      { method: "thread/loaded/list", params: { limit: 100, cursor: "page-2" } }, { method: "thread/read", params: { threadId: "own", includeTurns: false } },
    ]);
  });

  test("a thread unloaded meanwhile is left out, one that can't be read voids the list and is named", async () => {
    const other = nativeThread("other", cwd).thread, status = { type: "notLoaded" };
    const withOther = (thread: object) => scan({ threads: { ...fixture.threads, other: { thread } } });
    expect(await withOther({ ...other, status })).toMatchObject({ ids: ["own"], coverage: { state: "complete" } });
    for (const malformed of [{ ...other, id: "wrong", status }, { ...other, status, updatedAt: null }, { ...other, status: { type: "future" } }, { ...other, status: { type: "active" } }])
      expect((await withOther(malformed)).reason).toContain("thread other");
  });

  test.each([[[], undefined], [["thread-201"], "Codex discovery budget exhausted"]])("200 threads are read and not one more: %j", async (last, reason) => {
    const ids = ["own", ...Array.from({ length: 199 }, (_, i) => `thread-${i + 2}`)];
    const found = await scan({ threads: Object.fromEntries([...ids, ...last].map((id) => [id, nativeThread(id, cwd)])),
      pages: [{ data: ids.slice(0, 100), nextCursor: "page-2" }, { data: ids.slice(100), nextCursor: "page-3" }, { data: last, nextCursor: null }] });
    expect(found).toMatchObject({ ids, reads: ids, coverage: { state: reason ? "unavailable" : "complete" } });
    expect(found.reason).toBe(reason);
  });

  test("a list that repeats itself or stops halfway keeps its rows and never counts as complete", async () => {
    const [first = {}] = fixture.pages;
    for (const pages of [
      [first, { data: [], nextCursor: "page-2" }], [first, { data: "invalid" }], [first, { data: ["other", "own"], nextCursor: null }], [{ data: ["own"], nextCursor: "more" }, { data: [] }],
      [first, ...Array.from({ length: 20 }, (_, i) => ({ data: [], nextCursor: String(i) }))],
    ]) expect(await scan({ pages })).toMatchObject({ sessions: [{}], coverage: { state: "unavailable" }, reason: expect.any(String) });
  });
});

test("a server that isn't running, or whose socket or version is unclear, is never connected to", async () => {
  const ask = (daemon: object) => localDaemon(asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]));
  expect((await ask(fixture.daemon)).ok).toBeTrue();
  for (const change of [
    { appServerVersion: "unknown" }, { cliVersion: undefined }, { socketPath: undefined }, { status: "stopped" },
    ...["relative", "/path/../socket", "/socket:other", "/socket?query", "/socket#fragment", "/"].map((socketPath) => ({ socketPath })),
  ]) expect((await ask({ ...fixture.daemon, ...change })).ok, JSON.stringify(change)).toBeFalse();
});
