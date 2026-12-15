import { afterEach, beforeEach, expect, test } from "bun:test";
import { deliveryInput } from "./support/runtime/codex/worker-start";
import { createTree, type Tree } from "./tree";
import { receiptFixture } from "./worker-receipt-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-receipt-"); });
afterEach(() => tree.cleanup());

test("one private receipt keeps the slot and exposes no control or retry", async () => {
  const f = receiptFixture(tree);
  await f.approve();
  expect(f.transport.opens).toBe(0);
  expect(f.saved()).toBeUndefined();
  const result = await f.reply();
  expect(result).toMatchObject({ ok: true, value: { kind: "delivered", capacity: "hold" } });
  expect(result).not.toHaveProperty("follow");
  const worker = f.saved();
  if (worker?.state !== "owned") throw Error("missing worker");
  const { reservation, session } = worker.handle;
  const { branch, head } = f.choice.assignment;
  expect(f.calls.filter(call => call.method === "turn/start")).toEqual([{
    method: "turn/start", threadId: session.id, input: deliveryInput(reservation, branch, head, f.controller.installation),
  }]);
  expect((await f.reply()).ok).toBeFalse();
  expect((await f.ask()).ok).toBeFalse();
  expect(f.transport.opens).toBe(1);
  expect(f.transport.closes).toBe(1);
  expect(f.saved()).toEqual(worker);
});

test.each(["caller", "original", "same turn", "request", "question", "answer", "inactive", "package", "catalog", "branch"])(
  "refuse a substituted %s before any worker access", async drift => {
    const f = receiptFixture(tree);
    await f.approve();
    const { controller, state } = f;
    if (drift === "caller") {
      controller.owner.session.id = "other";
      f.registry.row.ref.id = "other";
    }
    if (drift === "original") controller.originalTurn = "other";
    if (drift === "same turn") controller.selectionId = controller.originalTurn;
    if (drift === "request") state.request += " run something";
    if (drift === "answer") state.answer = "Yes, resume with holds";
    if (drift === "question") state.question += " and execute";
    if (drift === "inactive") state.active = false;
    if (drift === "package") controller.installation.revision = "sha256:" + "b".repeat(64);
    if (drift === "catalog") controller.delivery = "replacement";
    if (drift === "branch") f.choice.assignment.branch += "-other";
    expect((await f.reply()).ok).toBeFalse();
    expect(f.transport.opens).toBe(0);
    expect(f.saved()).toBeUndefined();
  });

test.each(["lost", "inactive", "substituted"])("retain uncertain creation after %s native evidence", async fault => {
  const f = receiptFixture(tree);
  await f.approve();
  const start = f.transport.start;
  f.transport.start = async (call, signal) => {
    const reply = await start(call, signal);
    if (call.method === "thread/start") {
      if (fault === "lost") throw Error("disconnected");
      if (fault === "inactive") f.state.active = false;
      if (fault === "substituted") return { ok: true, value: { cwd: call.cwd, thread: {
        id: f.controller.owner.session.id, cwd: call.cwd, turns: [], source: "vscode", threadSource: "user",
        status: { type: "idle" }, updatedAt: 50, parentThreadId: null, forkedFromId: null,
      } } };
    }
    return reply;
  };
  expect((await f.reply()).ok).toBeFalse();
  expect(f.saved()?.state).toBe("outcome-unknown");
  f.state.active = true;
  expect((await f.reply()).ok).toBeFalse();
  expect(f.calls.map(c => c.method)).toEqual(["thread/start"]);
});

test.each(["continued", "late continuation", "command", "input", "thread", "turn", "report"])("reject %s drift in the receipt", async fault => {
  const f = receiptFixture(tree);
  await f.approve();
  f.transport.inspect = trial => {
    if (fault === "continued") f.native.state.later = true;
    if (fault === "late continuation") trial.state.before = call => {
      if (call.method === "thread/read" && call.includeTurns && trial.state.histories === 1) f.native.state.later = true;
    };
    if (fault === "command") trial.items.splice(1, 0, { id: "tool", type: "commandExecution" });
    if (fault === "input") trial.user.content[0].text += " extra";
    if (fault === "thread") trial.root.id = "different";
    if (fault === "turn") f.ack.id = "other";
    if (fault === "report") trial.final.text = "done";
  };
  expect((await f.reply()).ok).toBeFalse();
  expect(f.saved()?.state).toBe("owned");
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("concurrent approval and a lost turn reply cannot start another task", async () => {
  const f = receiptFixture(tree);
  await f.approve();
  const start = f.transport.start;
  f.transport.start = async (call, signal) => {
    const result = await start(call, signal);
    if (call.method === "turn/start") throw Error("lost response");
    return result;
  };
  const outcomes = await Promise.all([f.reply(), f.reply()]);
  expect(outcomes.every(result => !result.ok)).toBeTrue();
  expect(f.saved()).toMatchObject({ state: "outcome-unknown", session: { id: "fresh" } });
  expect(f.transport.opens).toBe(1);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("a later connection verifies the receipt before separately approved archive of just that turn", async () => {
  const f = receiptFixture(tree);
  await f.approve();
  const result = await f.reply();
  if (!result.ok || result.value.kind !== "delivered") throw Error("missing receipt");
  const worker = f.saved();
  if (worker?.state !== "owned") throw Error("missing worker");
  expect(f.transport.closes).toBe(1);
  const received = structuredClone(result.value);
  const checked = await f.reconnect(received);
  expect(checked).toMatchObject({ ok: true, value: { kind: "reconnected", capacity: "hold", turn: received.turn } });
  if (!checked.ok || checked.value.kind !== "reconnected") throw Error("missing reconnect");
  expect(f.transport.closes).toBe(2);
  expect(f.saved()).toEqual(worker);
  expect(f.archives()).toBeEmpty();
  f.confirm(checked.value.question);
  expect(await f.archive(received)).toEqual({ ok: true, value: { kind: "archived", capacity: "release", handle: worker.handle } });
  expect(f.trial().state.intent).toEqual([{ state: "archive-pending", handle: worker.handle,
    pending: { action: "archive", id: expect.any(String) } }]);
  expect(f.saved()).toBeUndefined();
  expect((await f.archive(received)).ok).toBeFalse();
  expect((await f.reply()).ok).toBeFalse();
  expect(f.archives()).toEqual([{ method: "thread/archive", threadId: worker.handle.session.id }]);
  expect(f.transport.opens).toBe(3);
  expect(f.transport.closes).toBe(3);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
});
