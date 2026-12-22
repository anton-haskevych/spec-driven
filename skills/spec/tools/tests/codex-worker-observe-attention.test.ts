import { afterEach, beforeEach, expect, test } from "bun:test";
import { reconcileWorker } from "./support/crew/worker-reconcile";
import { reconnectCodexWorker, type WorkerTrial } from "./support/runtime/codex/worker-reconnect";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-attention-"); });
afterEach(() => tree.cleanup());

async function active() {
  const f = worldFixture(tree);
  const [attempt] = unwrap(await f.tick());
  if (attempt?.state !== "owned") throw Error("expected an acknowledged turn");
  const { reservation } = attempt;
  const native = reconnectFixture(f);
  const handle = { reservation, session: f.session, turn: f.ack.id };
  const controls: string[] = [];
  const trial: WorkerTrial = { interrupt: async request => {
    controls.push(request.turnId);
    return { ok: true, value: {} };
  } };
  const follow = () => reconnectCodexWorker(f.input, reservation, native.ports, undefined, trial);
  return { ...native, controls, follow, trial, handle, stored: f.stored };
}

test.each(["waitingOnApproval", "waitingOnUserInput"])("a newer turn during %s permanently fences the route", async flag => {
  const f = await active();
  f.state.flags = [flag];
  const request = f.ports.request;
  f.ports.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (call.method === "thread/turns/list") f.state.later = true;
    return reply;
  };
  const worker = { state: "superseded", handle: f.handle } as const;
  expect(unwrap(await f.follow())).toEqual({ kind: "attention", capacity: "hold", reason: "unowned continuation", worker });
  expect(await f.stored()).toEqual([worker]);
  f.calls.length = 0;
  expect(unwrap(await f.follow())).toMatchObject({ worker });
  expect(f.calls).toBeEmpty();
  expect(f.controls).toBeEmpty();
  expect(f.proofs).toBeEmpty();
  expect(f.trial.turn).toBeUndefined();
});

test.each(["mixed", "duplicate", "resolved", "changed", "settled"])("refuse %s attention without control", async fault => {
  const f = await active();
  f.state.flags = ["waitingOnApproval"];
  if (fault === "mixed") f.state.flags.push("waitingOnUserInput");
  if (fault === "duplicate") f.state.flags.push("waitingOnApproval");
  const request = f.ports.request;
  f.ports.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (call.method === "thread/turns/list") {
      if (fault === "resolved") f.state.flags = [];
      if (fault === "changed") f.state.flags = ["waitingOnUserInput"];
      if (fault === "settled") return { ok: true, value: { data: [{ id: f.handle.turn, status: "completed" }], nextCursor: null } };
    }
    return reply;
  };
  expect(unwrap(await f.follow())).toMatchObject({ kind: "attention", capacity: "hold", reason: "ownership unverified" });
  expect(f.controls).toBeEmpty();
  expect(f.proofs).toBeEmpty();
  expect(f.trial.turn).toBeUndefined();
});

test("a stale approval on a completed handle has no actionable route", async () => {
  const { handle } = await active();
  const worker = { state: "owned", handle } as const;
  const result = reconcileWorker(worker, { handle, newestTurn: handle.turn, activity: "completed", attention: "approval" });
  expect(result).toEqual({ kind: "attention", capacity: "hold", worker, reason: "ownership unverified" });
});

test("one operation never resumes again after losing its original connection before control", async () => {
  const f = await active();
  const request = f.ports.request;
  f.ports.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (call.method === "thread/turns/list" && call.limit === 1) f.state.loaded = false;
    return reply;
  };
  expect(unwrap(await f.follow())).toMatchObject({ kind: "attention", capacity: "hold" });
  expect(f.calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
  expect(f.controls).toBeEmpty();
});

test.each(["turn", "session", "source", "generation"])("a foreign %s cannot route an answer to the assigned worker", async part => {
  const { handle } = await active();
  const foreign = structuredClone(handle);
  if (part === "turn") foreign.turn = "other";
  if (part === "session") foreign.session.id = "other";
  if (part === "generation") foreign.reservation.generation = "other";
  const session = part === "source" ? { ...foreign.session, source: { ...foreign.session.source, key: "other" } } : foreign.session;
  const worker = { state: "owned", handle } as const;
  const read = { handle: { ...foreign, session }, newestTurn: handle.turn, activity: "running", attention: "input" } as const;
  expect(reconcileWorker(worker, read, { action: "interrupt", id: "no" })).toEqual({
    kind: "attention", capacity: "hold", worker, reason: "ownership unverified",
  });
});
