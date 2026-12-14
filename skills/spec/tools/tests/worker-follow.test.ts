import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";
import { receiptFixture } from "./worker-receipt-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-follow-"); });
afterEach(() => tree.cleanup());

async function delivered() {
  const f = receiptFixture(tree);
  await f.approve();
  const result = await f.reply();
  if (!result.ok || result.value.kind !== "delivered") throw Error("missing receipt");
  const received = { ...structuredClone(result.value) };
  async function approveArchive() {
    const result = await f.reconnect(received);
    if (!result.ok || result.value.kind !== "reconnected") throw Error("missing reconnect");
    f.confirm(result.value.question);
  }
  return { ...f, received, approveArchive };
}

test.each(["user", "controller", "package", "catalog", "reservation", "approval", "history", "report", "turn"])(
  "separate reconnect refuses changed %s before worker access", async drift => {
    const f = await delivered();
    const { controller, received } = f;
    if (drift === "user") controller.owner.user = "other";
    if (drift === "controller") controller.owner.session.id = "another";
    if (drift === "package") controller.installation.version += ".1";
    if (drift === "catalog") controller.delivery += "new";
    if (drift === "history") received.history += "changed";
    if (drift === "report") received.turn.report += "changed";
    if (drift === "turn") received.turn.handle.turn = "changed";
    if (drift === "reservation" || drift === "approval") {
      const file = drift === "approval" ? join(tree.root, "worker-approval.json") : f.trial().file;
      const text = readFileSync(file);
      unlinkSync(file);
      writeFileSync(file, text);
    }
    expect(await f.reconnect(received)).toMatchObject({ ok: false, capacity: "hold" });
    expect(f.transport.opens).toBe(1);
    expect(f.saved()?.state).toBe("owned");
  });

test.each(["reconnect", "archive"] as const)("a continued thread is superseded during %s", async stage => {
  const f = await delivered();
  if (stage === "archive") await f.approveArchive();
  f.native.state.later = true;
  expect(await f[stage](f.received)).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.saved()).toEqual({ state: "superseded", handle: f.received.turn.handle });
  expect(f.archives()).toBeEmpty();
});

test.each(["no reconnect", "answer", "question", "turn", "selection", "inactive", "changed receipt", "missing worker",
  "tool", "user input", "descendant", "yielded", "changed reasoning", "history after intent", "extra user message"])(
  "no archive with %s", async fault => {
    const f = await delivered();
    const { received, controller, state, registry } = f;
    if (fault !== "no reconnect") await f.approveArchive();
    const trial = f.trial();
    if (fault === "answer") state.answer = "Yes, start one receipt-only worker";
    if (fault === "question") state.question += "and restart";
    if (fault === "turn") controller.selectionId = controller.originalTurn;
    if (fault === "selection") controller.binding += "changed";
    if (fault === "inactive") state.active = false;
    if (fault === "changed receipt") received.turn.newestTurn = "other";
    if (fault === "missing worker") registry.live.snapshot.sessions = [registry.row];
    if (fault === "tool") f.native.state.actions.unshift({ type: "commandExecution", id: "exec" });
    if (fault === "user input") trial.live.attention = "input";
    if (fault === "extra user message") trial.items.splice(1, 0, { ...trial.user, id: "later" });
    if (fault === "descendant") {
      const { ref } = trial.live;
      registry.live.snapshot.sessions = [...registry.live.snapshot.sessions,
        runtimeSession({ ...ref, id: "child" }, { cwd: "/outside", parent: ref })];
    }
    if (fault === "yielded") {
      const rpc = trial.host.rpc;
      trial.host.rpc = (call, signal) => call.method === "thread/backgroundTerminals/list"
        ? Promise.resolve({ ok: true, value: { data: [{ processId: "terminal" }], nextCursor: null } }) : rpc(call, signal);
    }
    if (fault === "changed reasoning") trial.items[1]!.id = "changed";
    if (fault === "history after intent") trial.state.before = call => {
      if (call.method === "thread/read" && call.includeTurns && f.saved()?.state === "archive-pending") trial.root.createdAt++;
    };
    expect(await f.archive(received)).toMatchObject({ ok: false, capacity: "hold" });
    expect(f.archives()).toBeEmpty();
    expect(f.saved()?.state).toBe(fault === "history after intent" ? "archive-pending" : "owned");
    expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
    expect(f.transport.opens).toBe(f.transport.closes);
  });

test.each(["ambiguous", "lost", "not listed", "changed history", "late user", "late descendant"])(
  "archive holds without retry after %s", async fault => {
    const f = await delivered();
    await f.approveArchive();
    const trial = f.trial();
    const rpc = trial.host.rpc;
    trial.host.rpc = async (call, signal) => {
      const result = await rpc(call, signal);
      if (call.method === "thread/archive") {
        if (fault === "ambiguous") return { ok: true, value: { unknown: true } };
        if (fault === "lost") throw Error("lost acknowledgement");
        if (fault === "not listed") trial.state.listed = false;
        if (fault === "changed history") trial.items[1]!.id = "archived";
        if (fault === "late user") f.native.state.later = true;
      }
      if (fault === "late descendant" && call.method === "thread/read" && trial.state.archived) {
        const { ref } = trial.live;
        f.registry.live.snapshot.sessions = [f.registry.row, runtimeSession({ ...ref, id: "child" }, { cwd: "/outside", parent: ref })];
      }
      return result;
    };
    expect(await f.archive(f.received)).toMatchObject({ ok: false, capacity: "hold" });
    expect(f.saved()?.state).toBe(fault === "lost" ? "archive-pending" : fault === "late user" ? "superseded" : "control-outcome-unknown");
    expect((await f.archive(f.received)).ok).toBeFalse();
    expect(f.archives()).toHaveLength(1);
    expect(f.transport.opens).toBe(f.transport.closes);
  });

test("only one archive can consume the same owned reservation", async () => {
  const f = await delivered();
  await f.approveArchive();
  const results = await Promise.all([f.archive(f.received), f.archive(f.received)]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(f.archives()).toHaveLength(1);
  expect(f.saved()).toBeUndefined();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("same-turn reconnect rereads worker evidence instead of reusing a stale question", async () => {
  const f = await delivered();
  const first = await f.reconnect(f.received);
  if (!first.ok || first.value.kind !== "reconnected") throw Error("missing reconnect");
  const question = join(tree.root, "worker-archive.json");
  const issued = readFileSync(question, "utf8");
  const reads = f.trial().state.histories;
  expect(await f.reconnect(f.received)).toEqual(first);
  expect(f.trial().state.histories).toBeGreaterThan(reads);
  f.trial().items[1]!.id = "changed";
  expect((await f.reconnect(f.received)).ok).toBeFalse();
  expect(readFileSync(question, "utf8")).toBe(issued);
  expect(f.saved()).toEqual({ state: "owned", handle: f.received.turn.handle });
  expect(f.archives()).toBeEmpty();
});

test("a missing or altered saved receipt cannot be replaced by an earlier caller copy", async () => {
  const f = await delivered();
  const path = join(tree.root, "worker-receipt.json");
  const saved = JSON.parse(readFileSync(path, "utf8"));
  expect(saved.receipt).toEqual(f.received);
  unlinkSync(path);
  expect((await f.reconnect(f.received)).ok).toBeFalse();
  writeFileSync(path, JSON.stringify({ ...saved, receipt: { ...saved.receipt, selectionId: "substitute" } }));
  expect((await f.reconnect(f.received)).ok).toBeFalse();
  expect(f.transport.opens).toBe(1);
  expect(f.saved()?.state).toBe("owned");
  expect(f.archives()).toBeEmpty();
});

test("an already active child prevents issuing the receipt", async () => {
  const f = receiptFixture(tree);
  await f.approve();
  f.transport.inspect = ({ live: { ref } }) => {
    const snapshot = f.registry.live.snapshot;
    snapshot.sessions = [...snapshot.sessions, runtimeSession({ ...ref, id: "child" }, { cwd: "/outside", parent: ref })];
  };
  expect(await f.reply()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.saved()?.state).toBe("owned");
  expect(f.archives()).toBeEmpty();
});
