import { afterEach, beforeEach, expect, test } from "bun:test";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-worker-pass-"); });
afterEach(() => tree.cleanup());

test.each([["waitingOnApproval", "approval"], ["waitingOnUserInput", "input"]])(
  "one confirmed pass observes %s and never answers or replays the turn", async (flag, reason) => {
    const f = workerPassFixture(tree);
    await f.approve();
    expect(f.calls).toBeEmpty();
    f.native.state.flags = [flag];
    const outcome = await f.pass();
    expect(outcome).toMatchObject({ ok: true, value: { kind: "attention", reason, capacity: "hold" } });
    if (!outcome.ok || outcome.value.kind !== "attention") throw Error("missing attention");
    const { worker } = outcome.value;
    expect(worker.handle.reservation).toMatchObject({ slot: 1, run: "alpha", target: f.choice.target });
    expect(await f.stored()).toEqual([worker]);
    expect(f.native.calls.map(c => c.method)).toEqual([
      "thread/read", "thread/resume", "thread/turns/list", "thread/read", "thread/turns/list",
    ]);
    expect(f.native.calls.every(c => c.threadId === worker.handle.session.id)).toBeTrue();
    expect((await f.pass()).ok).toBeFalse();
    expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  });

test("pending, stale or ambiguous controller evidence cannot authorize the confirmed pass", async () => {
  const f = workerPassFixture(tree);
  await f.approve();
  const read = f.authority.read;
  f.authority.read = async () => ({ ok: false, reason: "registry pending" });
  expect((await f.pass()).ok).toBeFalse();
  f.authority.read = read;
  const [registered] = f.state.controllers;
  if (!registered) throw Error("missing registered controller");
  registered.owner.machine = "other-host";
  expect((await f.pass()).ok).toBeFalse();
  registered.owner.machine = f.controller.owner.machine;
  f.state.controllers.push(structuredClone(f.sample.current));
  expect((await f.pass()).ok).toBeFalse();
  f.state.controllers.pop();
  f.sample.coverage = "incomplete";
  expect((await f.pass()).ok).toBeFalse();
  f.sample.coverage = "complete";
  tree.write("spec-board/crew/run-alpha.md", runText + "changed\n");
  expect((await f.pass()).ok).toBeFalse();
  tree.write("spec-board/crew/run-alpha.md", runText);
  f.state.answer = "Yes, resume in auto";
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect(f.native.calls).toBeEmpty();
  expect(await f.stored()).toBeEmpty();
});

test("a superseding user turn holds the exact original worker permanently", async () => {
  const f = workerPassFixture(tree);
  await f.approve();
  f.native.state.later = true;
  const result = await f.pass();
  expect(result).toMatchObject({ ok: true, value: {
    kind: "attention", reason: "unowned continuation", capacity: "hold", worker: { state: "superseded" },
  } });
  if (!result.ok || result.value.kind !== "attention") throw Error("missing superseded worker");
  expect(result.value.worker.handle.turn).toBe(f.ack.id);
  expect(await f.stored()).toEqual([result.value.worker]);
  expect(f.native.proofs).toBeEmpty();
});

test("a settled turn without independent process authority still holds its slot", async () => {
  const f = workerPassFixture(tree);
  await f.approve();
  f.native.state.status = "completed";
  expect(await f.pass()).toMatchObject({ ok: true, value: {
    kind: "attention", reason: "process cleanup unverified", capacity: "hold",
  } });
  expect(f.native.calls.some(c => c.method === "thread/backgroundTerminals/list")).toBeTrue();
  expect(await f.stored()).toHaveLength(1);
});

test.each(["slot", "pending", "generation"])("lost %s evidence after readback never authorizes another worker", async drift => {
  const f = workerPassFixture(tree);
  await f.approve();
  const file = stateDirIn(f.controller.common, "crew", "reservations.json");
  const board = f.world.board;
  let changed = false;
  f.world.board = async () => {
    const workers = reservationDocument(readIfPresent(file) ?? "", f.controller.common);
    const worker = workers?.[0];
    if (worker?.state === "owned" && !changed) {
      changed = true;
      if (drift === "pending") f.sample.inputs.plans = { ...f.sample.inputs.plans, pending: 1 };
      if (drift === "generation") f.state.controllers[0]!.generation = "next";
      if (drift === "slot") {
        worker.handle.reservation.slot++;
        tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
      }
    }
    return board();
  };
  expect((await f.pass()).ok).toBeFalse();
  expect(changed).toBeTrue();
  expect(f.native.calls).toBeEmpty();
  expect(await f.stored()).toMatchObject([{ state: "owned", handle: {
    turn: f.ack.id, reservation: { slot: drift === "slot" ? 2 : 1 },
  } }]);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("pending authority between scheduling and observation keeps the confirmed slot without touching the worker", async () => {
  const f = workerPassFixture(tree);
  await f.approve();
  const read = f.authority.read;
  const file = stateDirIn(f.controller.common, "crew", "reservations.json");
  let ownedReads = 0;
  f.authority.read = async (nonce, verify) => {
    const rows = reservationDocument(readIfPresent(file) ?? "", f.controller.common);
    if (rows?.[0]?.state === "owned" && ++ownedReads > 1) return { ok: false, reason: "registry pending" };
    return read(nonce, verify);
  };
  expect((await f.pass()).ok).toBeFalse();
  expect(ownedReads).toBe(2);
  expect(f.native.calls).toBeEmpty();
  expect(await f.stored()).toMatchObject([{ state: "owned", handle: { turn: f.ack.id, reservation: { slot: 1 } } }]);
});

test("a legacy overseer, malformed launch row or another run cannot supply authority", async () => {
  const f = workerPassFixture(tree);
  for (const text of [
    runText.replace("runner:", "overseer: controller\nrunner:"),
    runText.replace("## Launched", "## Launched\n- unreadable"),
    runText.replace("workers: 1", "workers: invalid"),
  ]) {
    tree.write("spec-board/crew/run-alpha.md", text);
    expect(f.world.run()).toBeUndefined();
  }
  tree.write("spec-board/crew/run-alpha.md", runText);
  tree.write("spec-board/crew/run.md", runText);
  expect(f.world.run()).toBeUndefined();
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});
