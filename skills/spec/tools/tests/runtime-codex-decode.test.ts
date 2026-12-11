import { describe, expect, test } from "bun:test";
import { codexSession, loadedPage } from "../runtime/codex/decode";
import { nativeThread } from "./codex-fixture";
import { scanLoaded } from "../runtime/codex/scan";
import { unverifiedManagedCapabilities } from "../runtime/capabilities";
import type { ReadOnlyRpc } from "../runtime/codex/transport";

const source = { runtime: "codex", key: "fixture" } as const;
const observedAt = "2026-11-09T04:00:00Z";
const metadata = (status: unknown) => ({ thread: { id: "own", cwd: "/work", updatedAt: 1794196800, status } });

describe("native session values", () => {
  test("retains native parentThreadId as a qualified delegation reference", () => {
    const raw = metadata({ type: "idle" });
    expect(codexSession(nativeThread("own", "/work", "parent"), "own", source, observedAt)).toMatchObject({
      ok: true, value: { parent: { source, id: "parent" } },
    });
    for (const fields of [{}, { parentThreadId: null }, { forkedFromId: "parent" }]) {
      const result = codexSession({ thread: { ...raw.thread, ...fields } }, "own", source, observedAt);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value).not.toHaveProperty("parent");
    }
  });

  test("malformed or self-parent metadata cannot grant delegation", () => {
    for (const parentThreadId of ["", "  ", 7, {}, "own"]) {
      expect(codexSession({ thread: { ...metadata({ type: "idle" }).thread, parentThreadId } }, "own", source, observedAt).ok).toBe(false);
    }
  });

  test("keeps input/approval/error attention while never mapping unloaded or future states to idle", () => {
    for (const flag of ["waitingOnApproval", "waitingOnUserInput"]) {
      const result = codexSession(metadata({ type: "active", activeFlags: [flag] }), "own", source, observedAt);
      expect(result.ok && result.value.attention).toBe(flag === "waitingOnApproval" ? "approval" : "input");
    }
    expect(codexSession(metadata({ type: "systemError" }), "own", source, observedAt)).toMatchObject({ ok: true, value: { status: "busy", attention: "error" } });
    for (const state of [{ type: "notLoaded" }, { type: "future" }, { type: "active", activeFlags: ["future"] }]) {
      expect(codexSession(metadata(state), "own", source, observedAt).ok).toBe(false);
    }
    expect(codexSession(metadata({ type: "idle" }), "different-id", source, observedAt).ok).toBe(false);
  });

  test("rejects malformed pages and timestamps", () => {
    for (const value of [undefined, {}, { data: [1] }, { data: [], nextCursor: 2 }]) expect(loadedPage(value).ok).toBe(false);
    expect(codexSession({ thread: { id: "own", cwd: "/work", updatedAt: Number.NaN } }, "own", source, observedAt).ok).toBe(false);
  });

  test("transport failure never certifies complete empty coverage", async () => {
    const rpc: ReadOnlyRpc = {
      request: async (method) => method === "thread/loaded/list" ? { ok: true, value: { data: ["own", "later"], nextCursor: null } } : { ok: false, reason: "connection lost" },
      close() {},
    };
    const result = await scanLoaded(rpc, source, observedAt);
    expect(result.reason).toBe("connection lost");
    expect(result.snapshot.coverage).toEqual([{ source, state: "unavailable", reason: "connection lost" }]);
  });

  test("read-only observations cannot enable any managed capability", () => {
    expect(unverifiedManagedCapabilities(source).map((c) => [c.capability, c.state])).toEqual([
      ["managed-ownership", "unverified"], ["background-workers", "unverified"], ["mixed-writers", "unverified"], ["native-installation", "unverified"],
    ]);
  });
});

test("delegation requires a matching native spawn even when the child inherited history", () => {
  const child = nativeThread("own", "/work", "parent").thread;
  const decode = (thread: object) => codexSession({ thread }, "own", source, observedAt);
  expect(decode(child)).toMatchObject({ ok: true, value: { parent: { id: "parent" } } });
  for (const patch of [{ parentThreadId: "other" }, { threadSource: "user" }, { source: "cli" },
    { source: { subAgent: "future" } }, { forkedFromId: 7 }, { parentThreadId: null }]) {
    expect(decode({ ...child, ...patch }).ok).toBe(false);
  }
});

test("only explicit pagination completion and well formed bounded IDs count", () => {
  for (const page of [{ data: [] }, { data: [" "], nextCursor: null }, { data: [], nextCursor: " " },
    { data: Array.from({ length: 101 }, (_, i) => String(i)), nextCursor: null }]) {
    expect(loadedPage(page).ok).toBe(false);
  }
});

test("a late final thread read cannot complete the scan", async () => {
  const controller = new AbortController();
  const rpc: ReadOnlyRpc = {
    async request(method) {
      if (method === "thread/loaded/list") return { ok: true, value: { data: ["own"], nextCursor: null } };
      controller.abort();
      return { ok: true, value: metadata({ type: "idle" }) };
    },
    close() {},
  };
  const result = await scanLoaded(rpc, source, observedAt, controller.signal);
  expect(result.snapshot.coverage[0]?.state).toBe("unavailable");
});
