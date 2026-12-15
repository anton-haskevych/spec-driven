import { afterEach, beforeEach, expect, test } from "bun:test";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { runInstalledCrewWorker } from "./support/runtime/codex/crew-worker";
import { readDelivery } from "./support/runtime/codex/crew-delivery";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-trial-"); });
afterEach(() => tree.cleanup());

async function confirmed() {
  const f = workerPassFixture(tree);
  await f.approve();
  const result = await f.pass();
  if (!result.ok || result.value.kind !== "wait") throw Error("expected a confirmed running worker");
  if (!("follow" in result)) throw Error("no controller follow-up");
  return { ...f, follow: result.follow, handle: result.value.worker.handle };
}

test("the confirmed controller can reconnect and verify its completed turn without replaying approval", async () => {
  const f = await confirmed();
  f.native.state.loaded = false;
  f.native.state.status = "completed";
  expect(await f.follow("observe")).toMatchObject({
    ok: true, value: { kind: "attention", capacity: "hold", reason: "process cleanup unverified" },
    turn: { activity: "completed", report: "Crew: needs you 0 · next nothing" },
  });
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.native.calls.filter(c => c.method === "thread/resume")).toHaveLength(2);
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});

test("only the confirmed pass supplies follow-up, and the installed entry refuses auto mode", async () => {
  const f = workerPassFixture(tree);
  const question = await f.pass();
  expect(question).toMatchObject({ ok: true, value: { kind: "question" } });
  expect(question).not.toHaveProperty("follow");
  expect((await runInstalledCrewWorker({ ...f.request, mode: "auto" })).ok).toBeFalse();
  f.request.action = "confirm-resume";
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});

test("one exact interrupt stores intent first and checks the terminal state independently on reconnect", async () => {
  const f = await confirmed();
  const expected = structuredClone(f.handle);
  f.handle.turn = "caller-edited";
  f.handle.session.id = "other";
  const file = stateDirIn(f.controller.common, "crew", "reservations.json");
  let during: ReturnType<typeof reservationDocument>;
  const interrupt = f.transport.interrupt;
  f.transport.interrupt = async (call, signal) => {
    during = reservationDocument(readIfPresent(file) ?? "", f.controller.common);
    const reply = await interrupt(call, signal);
    f.native.state.status = "inProgress";
    return reply;
  };
  expect(await f.follow("interrupt")).toMatchObject({
    ok: true, value: { kind: "wait", capacity: "hold", worker: { state: "stopping" } }, turn: { activity: "running" },
  });
  expect(during).toMatchObject([{ state: "stopping", handle: expected, pending: { action: "interrupt" } }]);
  f.native.state.status = "interrupted";
  f.native.state.loaded = false;
  expect(await f.follow("observe")).toMatchObject({
    ok: true, value: { reason: "process cleanup unverified", capacity: "hold" },
    turn: { activity: "interrupted", handle: expected, children: { foreground: "unknown", descendants: "unknown" } },
  });
  await f.follow("interrupt");
  expect(f.interrupts).toEqual([{ method: "turn/interrupt", threadId: expected.session.id, turnId: expected.turn }]);
  expect(f.transport.closed).toBe(3);
  expect(during).toEqual(await f.stored());
});

test("an overlapping observation cannot race the interrupt receipt", async () => {
  const f = await confirmed();
  const send = f.transport.interrupt;
  let blocked = false;
  f.transport.interrupt = async (...args) => {
    blocked = !(await f.follow("observe")).ok;
    return send(...args);
  };
  expect(await f.follow("interrupt")).toMatchObject({ value: { capacity: "hold", worker: { state: "stopping" } } });
  expect(blocked).toBeTrue();
  expect(f.transport.closed).toBe(1);
  expect(f.interrupts).toHaveLength(1);
});

test.each(["acknowledged", "lost"])("a failed board refresh preserves the %s interrupt outcome without replay", async outcome => {
  const f = await confirmed();
  const board = f.world.board;
  const send = f.transport.interrupt;
  f.transport.interrupt = async (...args) => {
    const reply = await send(...args);
    f.world.board = async () => ({ ok: false, reason: "disconnected" });
    if (outcome === "lost") throw Error("missing interrupt reply");
    return reply;
  };
  expect((await f.follow("interrupt")).ok).toBeFalse();
  f.world.board = board;
  expect(await f.stored()).toMatchObject([{ state: "stopping", handle: f.handle }]);
  const reason = outcome === "lost" ? "control unconfirmed" : "process cleanup unverified";
  expect(await f.follow("observe")).toMatchObject({ value: { capacity: "hold", reason } });
  const workers = [{ state: "owned", handle: f.handle } as const];
  tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
  f.native.state.status = "inProgress";
  expect((await f.follow("interrupt")).ok).toBeFalse();
  expect(f.interrupts).toHaveLength(1);
});

test.each(["lost", "malformed"])("a %s interrupt receipt stays uncertain without retry", async fault => {
  const f = await confirmed();
  const interrupt = f.transport.interrupt;
  f.transport.interrupt = async (...args) => {
    await interrupt(...args);
    if (fault === "lost") throw Error("disconnected");
    return { ok: true, value: { status: "ok" } };
  };
  for (const action of ["interrupt", "observe", "interrupt"] as const) {
    expect(await f.follow(action)).toMatchObject({
      ok: true, value: { capacity: "hold", worker: { state: "control-outcome-unknown" }, reason: "control unconfirmed" },
    });
  }
  expect(f.interrupts).toHaveLength(1);
});

test.each(["inactive", "generation", "turn", "session"])("changed %s blocks follow-up before worker access", async drift => {
  const f = await confirmed();
  f.native.calls.length = 0;
  if (drift === "inactive") f.state.active = false;
  if (drift === "generation") f.state.controllers[0]!.generation = "other";
  if (drift === "turn" || drift === "session") {
    const handle = structuredClone(f.handle);
    if (drift === "turn") handle.turn = "later";
    else handle.session.id = "same-title";
    tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
  }
  expect((await f.follow("interrupt")).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
  expect(f.interrupts).toBeEmpty();
});

test.each(["approval", "input"])("an outstanding %s stops dispatch", async reason => {
  const f = await confirmed();
  f.native.state.flags = [reason === "input" ? "waitingOnUserInput" : "waitingOnApproval"];
  expect(await f.follow("interrupt")).toMatchObject({ ok: true, value: { kind: "attention", reason, capacity: "hold" } });
  expect(f.interrupts).toBeEmpty();
});

test.each(["interrupt", "report"])("human continuation during %s permanently supersedes the exact handle", async stage => {
  const f = await confirmed();
  if (stage === "report") f.native.state.status = "completed";
  const request = f.native.ports.request;
  f.native.ports.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (stage === "report" ? call.method === "thread/items/list" : call.method === "thread/turns/list" && call.limit === 1) {
      f.native.state.later = true;
    }
    return reply;
  };
  const result = await f.follow("interrupt");
  expect(result).toMatchObject({ ok: true, value: { reason: "unowned continuation", capacity: "hold" } });
  if (!result.ok) throw Error(result.reason);
  expect(result.turn).toBeUndefined();
  f.native.calls.length = 0;
  f.native.state.later = false;
  expect(await f.follow("interrupt")).toMatchObject({ value: { worker: { state: "superseded", handle: f.handle } } });
  expect(f.native.calls).toBeEmpty();
  expect(f.interrupts).toBeEmpty();
});

test("a human arriving during the last controller refresh fences even an already recorded interrupt", async () => {
  const f = await confirmed();
  f.native.calls.length = 0;
  const board = f.world.board;
  f.world.board = async () => {
    const checks = f.native.calls.filter(c => c.method === "thread/turns/list" && c.limit === 1);
    if (checks.length === 2) f.native.state.later = true;
    return board();
  };
  expect(await f.follow("interrupt")).toMatchObject({ value: { reason: "unowned continuation", capacity: "hold" } });
  expect(f.interrupts).toBeEmpty();
});

test("a delivery trial binds approval to the marked origin and sends only a receipt request", async () => {
  const f = workerPassFixture(tree);
  f.controller.delivery = "fixture-generation-and-catalog";
  await f.approve();
  expect(f.state.question).toContain("Delivery check only");
  f.controller.delivery = "changed";
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  f.controller.delivery = "fixture-generation-and-catalog";
  const started = await f.pass();
  if (!started.ok || !("follow" in started) || started.value.kind !== "wait") throw Error("expected delivery");
  const { handle } = started.value.worker;
  const turn = f.calls.find(call => call.method === "turn/start");
  expect(turn?.input[0].text).toContain("Do not execute the phase");
  expect(turn?.input[0].text).toContain(handle.reservation.launchKey);
  expect(turn?.input[0].text).not.toContain("Follow the exact request");
  expect(turn?.input[1]).toEqual({ type: "skill", name: "spec", path: f.controller.installation.skill });
  f.native.state.status = "completed";
  const input = { id: "msg", type: "userMessage", content: turn?.input };
  f.native.state.actions = [input];
  expect((await readDelivery(handle, started.follow)).ok).toBeFalse();
  f.native.state.report = handle.reservation.launchKey;
  for (const items of [
    [],
    [{ id: "action", type: "commandExecution" }, input],
    [{ id: "continued", type: "userMessage", content: [{ type: "text", text: "Keep working" }] }, input],
    [{ id: "extra", type: "agentMessage", phase: "final_answer", text: "other report" }, input],
  ]) {
    f.native.state.actions = items;
    expect((await readDelivery(handle, started.follow)).ok).toBeFalse();
  }
  f.native.state.actions = [input];
  const received = await readDelivery(handle, started.follow);
  expect(received).toMatchObject({ ok: true, value: { kind: "delivered", capacity: "hold",
    turn: { handle, activity: "completed", report: handle.reservation.launchKey, singleReply: { inputId: "msg", finalId: "report" } } } });
  expect(received).not.toHaveProperty("follow");
  expect(await f.stored()).toEqual([{ state: "owned", handle }]);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.interrupts).toBeEmpty();
});
