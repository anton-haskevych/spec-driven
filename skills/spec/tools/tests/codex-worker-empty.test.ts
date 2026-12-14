import { afterEach, beforeEach, expect, test } from "bun:test";
import { startFixture } from "./codex-worker-start-fixture";
import { createTree, type Tree } from "./tree";
import { readWorkerReservations } from "../crew/reservations";
import { unwrap } from "./crew-tick-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("fresh-worker-"); });
afterEach(() => tree.cleanup());

test("cancellation at the send boundary preserves the named session and never retries", async () => {
  const f = await startFixture(tree);
  const cancel = new AbortController();
  const send = f.ports.request;
  f.ports.cancel = cancel.signal;
  f.ports.request = async (request, signal) => {
    if (request.method === "turn/start") {
      cancel.abort();
      return { ok: false, reason: "private transport detail" };
    }
    return send(request, signal);
  };
  const result = await f.start();
  expect(result).toMatchObject({ ok: false, partialSession: f.session });
  if (!result.ok) {
    expect(result.reason).toContain("turn/start");
    expect(result.reason).toContain("cancelled");
    expect(result.reason).not.toContain("private transport detail");
  }
  f.ports.cancel = undefined;
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls.filter(r => r.method === "thread/start")).toHaveLength(1);
  expect(f.calls.filter(r => r.method === "turn/start")).toHaveLength(0);
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{
    state: "outcome-unknown", reservation: f.reservation, session: f.session,
  }]);
});

test.each(["valid", "timestamp", "missing", "prior", "extra", "different", "mode", "name", "refused", "busy"])(
  "paginated worker requires positive empty history around naming (%s)", async fault => {
    const f = await startFixture(tree);
    Object.assign(f.root, { sessionId: "fresh", createdAt: 12, ephemeral: false, historyMode: "paginated" });
    const send = f.ports.request;
    const events: string[] = [];
    let named = false, sent = false;
    f.ports.request = async (request, signal) => {
      if (request.method === "thread/turns/list" && !sent)
        return { ok: false, reason: "Codex RPC error -32600" };
      if (request.method === "thread/name/set") { events.push("name"); named = true; }
      if (request.method === "turn/start") { events.push("send"); sent = true; }
      const result = await send(request, signal);
      if (request.method !== "thread/read" || !request.includeTurns) return result;
      events.push("full");
      if (fault === "refused") return { ok: false, reason: "unavailable" };
      const thread = { ...f.root, createdAt: 13, status: { type: "idle" }, name: named ? "alpha execute 1" : null, turns: [] };
      if (fault === "missing") Object.assign(thread, { turns: undefined });
      if (fault === "prior" || (fault === "extra" && named)) Object.assign(thread, { turns: [{ id: "earlier" }] });
      if (fault === "timestamp" && named) thread.createdAt++;
      if (fault === "different") Object.assign(thread, { sessionId: "other" });
      if (fault === "mode" && named) Object.assign(thread, { historyMode: "legacy" });
      if (fault === "name" && named) thread.name = null;
      if (fault === "busy" && named) Object.assign(thread, { status: { type: "active", activeFlags: [] } });
      return { ok: true, value: { thread } };
    };
    const result = await f.start();
    if (fault === "valid" || fault === "timestamp") {
      expect(result.ok).toBeTrue();
      expect(events).toEqual(["full", "name", "full", "send"]);
    } else {
      expect(result.ok).toBeFalse();
      expect(events).not.toContain("send");
      expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{
        state: "outcome-unknown", reservation: f.reservation, session: f.session,
      }]);
    }
    expect((await f.start()).ok).toBeFalse();
    expect(f.calls.filter(r => r.method === "thread/start")).toHaveLength(1);
  });
