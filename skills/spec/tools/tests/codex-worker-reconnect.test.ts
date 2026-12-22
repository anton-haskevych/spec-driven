import { afterEach, beforeEach, expect, test } from "bun:test";
import { observeReservedWorker } from "./support/crew/simulated-reservations";
import { reconnectCodexWorker } from "./support/runtime/codex/worker-reconnect";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-reconnect-"); });
afterEach(() => tree.cleanup());

async function setup(sitter = false) {
  const first = worldFixture(tree, { sitter });
  const [attempt] = unwrap(await first.tick());
  if (attempt?.state !== "owned") throw Error("missing original launch");
  const restarted = worldFixture(tree, { sitter });
  const native = reconnectFixture(restarted);
  const { reservation } = attempt;
  const owned = { state: "owned", handle: { reservation, session: first.session, turn: first.ack.id } } as const;
  const reconnect = (receipt?: Parameters<typeof reconnectCodexWorker>[3]) =>
    reconnectCodexWorker(restarted.input, reservation, native.ports, receipt);
  return { ...restarted, ...native, reservation, owned, reconnect };
}

test("a restarted controller rejoins the saved turn after unload", async () => {
  const f = await setup();
  expect(unwrap(await f.reconnect())).toEqual({ kind: "wait", capacity: "hold", worker: f.owned });
  expect(f.calls.map(c => c.method)).toEqual([
    "thread/read", "thread/resume", "thread/turns/list", "thread/read", "thread/turns/list",
  ]);
  expect(f.calls.every(c => c.threadId === f.owned.handle.session.id)).toBeTrue();
  expect(f.proofs).toBeEmpty();
  f.state.status = "completed";
  expect(unwrap(await f.reconnect())).toMatchObject({ kind: "close-out", capacity: "hold", verdict: { kind: "ok" } });
  expect(f.calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
  expect(f.calls.find(c => c.method === "thread/items/list")).toMatchObject({ turnId: f.owned.handle.turn });
  expect(f.proofs).toEqual([f.owned.handle, f.owned.handle]);
  expect(await f.stored()).toEqual([f.owned]);
  expect(unwrap(await f.tick())).toEqual([]);
});

test.each([
  ["waitingOnApproval", "approval"], ["waitingOnUserInput", "input"],
])("reconnect reports %s without answering or collecting completion", async (flag, reason) => {
  const f = await setup();
  f.state.flags.push(flag);
  expect(unwrap(await f.reconnect())).toEqual({ kind: "attention", reason, capacity: "hold", worker: f.owned });
  expect(f.proofs).toBeEmpty();
  expect(await f.stored()).toEqual([f.owned]);
});

test("a later turn permanently fences the saved worker across reconnects", async () => {
  const f = await setup();
  f.state.later = true;
  expect(unwrap(await f.reconnect())).toMatchObject({ kind: "attention", reason: "unowned continuation", capacity: "hold" });
  expect(f.calls.at(-1)).toMatchObject({ method: "thread/turns/list", cursor: "prior" });
  expect(f.proofs).toBeEmpty();
  f.calls.length = 0;
  f.state.later = false;
  expect(unwrap(await f.reconnect())).toMatchObject({ worker: { state: "superseded" } });
  expect(f.calls).toBeEmpty();
  expect(await f.stored()).toEqual([{ ...f.owned, state: "superseded" }]);
});

test("an unconfirmed turn start cannot adopt a thread's newest turn", async () => {
  const first = worldFixture(tree);
  const send = first.deps.codex.request;
  first.deps.codex.request = async (request, signal) => {
    const result = await send(request, signal);
    if (request.method === "turn/start") throw Error("lost turn reply");
    return result;
  };
  const [attempt] = unwrap(await first.tick());
  if (attempt?.state !== "unconfirmed") throw Error("expected lost turn");
  const f = worldFixture(tree);
  const native = reconnectFixture(f);
  expect((await reconnectCodexWorker(f.input, attempt.reservation, native.ports)).ok).toBeFalse();
  expect(native.calls).toBeEmpty();
  expect(unwrap(await f.tick())).toBeEmpty();
  expect(f.calls).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "outcome-unknown", session: first.session, reservation: attempt.reservation }]);
});

test("stale reservation, controller, source or release prevents all native reads", async () => {
  const f = await setup();
  for (const patch of [{ generation: "old" }, { machine: "other" }, { user: "other" }, { slot: 2 }, { launchKey: "old" }]) {
    expect((await reconnectCodexWorker(f.input, { ...f.reservation, ...patch }, f.ports)).ok).toBeFalse();
  }
  f.ports.source.key = "other";
  expect((await f.reconnect()).ok).toBeFalse();
  f.ports.source.key = "home";
  f.sample.caller.session.id = "other";
  expect((await f.reconnect()).ok).toBeFalse();
  f.sample.caller.session.id = f.input.expected.owner.session.id;
  f.sample.installations = f.sample.installations.filter(i => i.source.runtime !== "codex");
  expect((await f.reconnect()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect(await f.stored()).toEqual([f.owned]);
});

test.each(["lost", "foreign", "fork", "cwd", "drift", "missing"])("a %s reply keeps the slot", async fault => {
  const f = await setup();
  const send = f.ports.request;
  f.ports.request = async (request, signal) => {
    const response = await send(request, signal);
    if (request.method === "thread/resume") {
      if (fault === "lost") throw Error("disconnected");
      if (fault === "drift") f.ports.source.key = "other";
      const cwd = f.reservation.cwd;
      const patch = fault === "foreign" ? { id: "wrong" } : fault === "fork" ? { forkedFromId: "parent" }
        : fault === "cwd" ? { cwd: "/elsewhere" } : {};
      return { ok: true, value: { cwd, thread: { ...f.thread(), ...patch } } };
    }
    if (fault === "missing" && request.method === "thread/turns/list") return { ok: true, value: { data: [], nextCursor: null } };
    return response;
  };
  const result = await f.reconnect();
  if (result.ok) expect(result.value).toMatchObject({ kind: "attention", capacity: "hold" });
  expect(f.calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
  expect(f.proofs).toBeEmpty();
  expect(await f.stored()).toEqual([f.owned]);
});

test("a babysitter with a live PR claim remains waiting", async () => {
  const f = await setup(true);
  f.state.status = "completed";
  f.state.claimLive = true;
  expect(unwrap(await f.reconnect())).toMatchObject({ capacity: "hold", verdict: { kind: "waiting", claim: "pr-A" } });
});

async function pendingArchive() {
  const f = await setup();
  f.state.status = "completed";
  f.state.loaded = true;
  const { handle } = f.owned;
  const intent = { action: "archive", id: "receipt" } as const;
  const pending = unwrap(await observeReservedWorker(f.ctx, f.owned, {
    handle, activity: "completed", newestTurn: handle.turn,
    children: { foreground: "clear", yielded: "clear", descendants: "clear" },
    completion: { handle, text: "Crew: needs you 0 · next nothing", facts: {
      kind: "execute", tree: handle.reservation.cwd, dirty: false, handedOff: true, pushed: true, claimLive: false,
    } },
  }, intent));
  if (pending.kind !== "control") throw Error("expected archive intent");
  return { ...f, ack: { ...pending.request, outcome: "acknowledged" } as const };
}

test("only the exact archive receipt and verified fresh completion release a pending slot", async () => {
  const f = await pendingArchive();
  expect(unwrap(await f.reconnect())).toMatchObject({ capacity: "hold", worker: { state: "control-outcome-unknown" } });
  expect(unwrap(await f.reconnect({ ...f.ack, id: "other" })).capacity).toBe("hold");
  f.state.child = true;
  expect(unwrap(await f.reconnect(f.ack))).toMatchObject({ capacity: "hold", reason: "process cleanup unverified" });
  f.state.child = false;
  f.state.pushed = false;
  expect(unwrap(await f.reconnect(f.ack))).toMatchObject({ capacity: "hold", verdict: { kind: "missing" } });
  f.state.pushed = true;
  expect(unwrap(await f.reconnect(f.ack))).toMatchObject({ kind: "closed", capacity: "release" });
  expect(await f.stored()).toEqual([]);
});

test("a continuation during completion supersedes even an acknowledged archive", async () => {
  const f = await pendingArchive();
  const evidence = f.ports.evidence;
  f.ports.evidence = handle => {
    const proof = evidence(handle);
    return { ...proof, closeOut: signal => { f.state.later = true; return proof.closeOut(signal); } };
  };
  expect(unwrap(await f.reconnect(f.ack))).toMatchObject({ capacity: "hold", worker: { state: "superseded" } });
  expect(await f.stored()).toMatchObject([{ state: "superseded", handle: f.owned.handle }]);
});

test.each(["authority", "resume"])("a stalled %s reply cannot keep the lease after cancellation", async stage => {
  const f = await setup();
  const cancel = new AbortController();
  f.ports.cancel = cancel.signal;
  const stall = () => {
    cancel.abort();
    return new Promise<never>(() => {});
  };
  const send = f.ports.request;
  if (stage === "authority") f.ports.read = stall;
  else f.ports.request = (r, signal) => r.method === "thread/resume" ? stall() : send(r, signal);
  expect((await f.reconnect()).ok).toBeFalse();
  expect(await f.stored()).toEqual([f.owned]);
});

test.each(["disconnect", "foreign", "attached", "ephemeral", "unknown"])("an initial %s read never resumes a thread", async fault => {
  const f = await setup();
  const send = f.ports.request;
  f.ports.request = async (request, signal) => {
    const result = await send(request, signal);
    if (request.method !== "thread/read") return result;
    if (fault === "disconnect") return { ok: false, reason: "lost" };
    const patch = fault === "foreign" ? { id: "other" } : fault === "attached" ? { attachedToThreadId: "elsewhere" }
      : fault === "ephemeral" ? { ephemeral: true } : { status: { type: "unidentified" } };
    return { ok: true, value: { thread: { ...f.thread(), ...patch } } };
  };
  expect(unwrap(await f.reconnect())).toMatchObject({ capacity: "hold", kind: "attention" });
  expect(f.calls.map(r => r.method)).toEqual(["thread/read"]);
  expect(await f.stored()).toEqual([f.owned]);
});

test("a changed release during close-out cannot consume the archive receipt", async () => {
  const f = await pendingArchive();
  const evidence = f.ports.evidence;
  f.ports.evidence = handle => {
    const proof = evidence(handle);
    return { ...proof, closeOut: signal => {
      f.sample.installations = f.sample.installations.map(i => ({ ...i, revision: "sha256:" + "b".repeat(64) }));
      return proof.closeOut(signal);
    } };
  };
  expect((await f.reconnect(f.ack)).ok).toBeFalse();
  expect(await f.stored()).toMatchObject([{ state: "archive-pending", handle: f.owned.handle }]);
});

test("an unloaded thread with an outstanding archive is never reactivated", async () => {
  const f = await pendingArchive();
  f.state.loaded = false;
  expect(unwrap(await f.reconnect(f.ack))).toMatchObject({ capacity: "hold", worker: { state: "control-outcome-unknown" } });
  expect(f.calls.map(c => c.method)).toEqual(["thread/read"]);
});
