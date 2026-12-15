import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { archiveCrewDelivery, observeCrewDelivery } from "./support/runtime/codex/crew-delivery-archive";
import { archiveInstalledCrewDelivery, observeInstalledCrewDelivery } from "./support/runtime/codex/crew-worker";
import { completedDelivery, deliveredFixture, deliveryArchiveFixture, deliveryNativeFixture } from "./crew-delivery-archive-fixture";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { otherCodexSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("delivery-archive-"); });
afterEach(() => tree.cleanup());

async function setup(mode: "launch" | "delivered" = "delivered") {
  const f = workerPassFixture(tree);
  f.controller.delivery = "pinned trial";
  await f.approve();
  const trial = mode === "launch" ? await deliveryArchiveFixture(f) : deliveredFixture(f);
  const archives = () => trial.calls.filter(c => c.method === "thread/archive");
  return { ...trial, f, archives };
}

test("only the confirmed receipt can be archived once, with intent before RPC and history after acknowledgement", async () => {
  const { archive, state, saved, handle, archives, calls, f, received } = await setup("launch");
  expect(received).toEqual(completedDelivery(handle));
  expect(f.state.question).toContain("separate archive");
  expect(await archive()).toEqual({ ok: true, value: { kind: "archived", capacity: "release", handle } });
  expect(state.intent).toEqual([{ state: "archive-pending", handle, pending: { action: "archive", id: expect.any(String) } }]);
  expect(archives()).toEqual([{ method: "thread/archive", threadId: handle.session.id }]);
  const last = { method: "thread/read", threadId: handle.session.id, includeTurns: true } as const;
  expect(calls.slice(-4)).toEqual([last, archives()[0]!, { method: "thread/list", archived: true, cwd: handle.reservation.cwd, limit: 2 }, last]);
  expect(saved()).toBeUndefined();
  const count = calls.length;
  expect(await archive()).toMatchObject({ ok: false, capacity: "hold" });
  expect(calls).toHaveLength(count);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.interrupts).toBeEmpty();
  expect(f.native.proofs).toBeEmpty();
});

test("a delivered worker can be observed and archived without starting another turn", async () => {
  const { f, received, host, archive, handle, saved, archives } = await setup();
  expect(await observeCrewDelivery(f.request, host)).toEqual({ ok: true, value: received });
  expect(saved()).toEqual([{ state: "owned", handle }]);
  expect(await archive()).toEqual({ ok: true, value: { kind: "archived", capacity: "release", handle } });
  expect(archives()).toHaveLength(1);
  expect(saved()).toBeUndefined();
  expect(f.calls).toBeEmpty();
});

test("installed observation and archive refuse an unmarked request without touching the reservation", async () => {
  const { f, received, saved, handle } = await setup();
  expect(await observeInstalledCrewDelivery(f.request, "invalid")).toMatchObject({ ok: false, capacity: "hold" });
  expect(await archiveInstalledCrewDelivery(f.request, "invalid", received)).toMatchObject({ ok: false, capacity: "hold" });
  expect(saved()).toEqual([{ state: "owned", handle }]);
});

type Trial = Awaited<ReturnType<typeof setup>>;
const invalid: Record<string, (trial: Trial) => void> = {
  controller: ({ f }) => { f.controller.selectionId = "another"; },
  peer: ({ f }) => { f.controller.peerBinding = "another"; },
  marker: ({ host }) => { host.delivery.verified = () => false; },
  binding: ({ f }) => { f.controller.delivery = "another"; },
  tip: ({ f }) => { f.registry.tip = "a".repeat(40); },
  session: ({ live }) => { live.ref.id = "different"; },
  source: ({ live }) => { live.ref.source = otherCodexSource; },
  checkout: ({ f }) => { f.sample.checkouts[0]!.clean = false; },
  roster: ({ f }) => { const { snapshot } = f.sample.inputs; snapshot.sessions = snapshot.sessions.slice(0, 1); },
  receipt: ({ received }) => { received.turn.handle.turn = "other"; },
  reservation: ({ file }) => { const data = readFileSync(file); unlinkSync(file); writeFileSync(file, data); },
};
for (const [name, change] of Object.entries(invalid)) {
  test("delivery archive refuses changed " + name + " before native access", async () => {
    const trial = await setup();
    change(trial);
    expect(await trial.archive()).toMatchObject({ ok: false, capacity: "hold" });
    expect(trial.calls).toBeEmpty();
    expect(trial.f.calls).toBeEmpty();
    expect(trial.saved()).toEqual([{ state: "owned", handle: trial.handle }]);
  });
}

const unsafe: Record<string, (trial: Trial) => void> = {
  "native id": ({ root }) => { root.id = "another"; },
  "native cwd": ({ root }) => { root.cwd += "-other"; },
  "native title": ({ root }) => { root.name += " other"; },
  "later turn": ({ f }) => { f.native.state.later = true; },
  "tool item": ({ f }) => { f.native.state.actions.unshift({ type: "commandExecution", id: "cmd" }); },
  "unknown history item": ({ items }) => { items.push({ type: "newTool", id: "cmd" }); },
  "changed input": ({ user }) => { user.content[0].text = "Execute"; },
  "conflicting paged input": ({ f, user }) => {
    f.native.state.actions = [{ ...user, content: [{ type: "text", text: "Work" }] }];
  },
  "changed reply": ({ final }) => { final.id = "different"; },
  "different key": ({ f }) => { f.native.state.report += "!"; },
  "yielded terminal": ({ host }) => {
    const send = host.rpc;
    host.rpc = async (call, signal) => call.method === "thread/backgroundTerminals/list"
      ? { ok: true, value: { data: [{ processId: "child" }], nextCursor: null } } : send(call, signal);
  },
};
for (const [name, change] of Object.entries(unsafe)) {
  test("delivery archive holds on " + name, async () => {
    const trial = await setup();
    change(trial);
    expect(await trial.archive()).toMatchObject({ ok: false, capacity: "hold" });
    expect(trial.archives()).toBeEmpty();
    expect(trial.f.calls).toBeEmpty();
    const state = name === "later turn" ? "superseded" : "owned";
    expect(trial.saved()).toEqual([{ state, handle: trial.handle }]);
  });
}

test.each(["continuation", "tool", "replacement", "lost connection"])("final check fences %s after intent", async drift => {
  const { f, state, items, root, archive, saved, archives } = await setup();
  state.before = call => {
    if (state.histories !== 1 || call.method !== "thread/read" || !call.includeTurns) return;
    if (drift === "continuation") f.native.state.later = true;
    if (drift === "tool") items.push({ type: "commandExecution", id: "new" });
    if (drift === "replacement") root.createdAt++;
    if (drift === "lost connection") state.active = false;
  };
  expect(await archive()).toMatchObject({ ok: false, capacity: "hold" });
  expect(saved()?.[0]?.state).toBe(drift === "continuation" ? "superseded" : "archive-pending");
  expect(archives()).toBeEmpty();
});

test.each(["ambiguous", "lost", "missing archive", "changed session", "continued", "changed authority", "late tool"])(
  "delivery retains the reservation and never retries after %s", async drift => {
    const { archive, state, f, archives, saved, root, file, items, host } = await setup();
    const rpc = host.rpc;
    host.rpc = async (call, signal) => {
      const reply = await rpc(call, signal);
      if (call.method === "thread/archive") {
        if (drift === "ambiguous") return { ok: true, value: { threadId: "other" } };
        if (drift === "lost") throw Error("lost response");
        if (drift === "missing archive") state.listed = false;
        if (drift === "changed session") root.id = "another";
        if (drift === "continued") f.native.state.later = true;
        if (drift === "changed authority") f.state.active = false;
        if (drift === "late tool") items.push({ type: "commandExecution", id: "cmd" });
      }
      return reply;
    };
    expect(await archive()).toMatchObject({ ok: false, capacity: "hold" });
    expect(existsSync(file)).toBeTrue();
    expect(saved()?.[0]?.state).toBe(drift === "lost" ? "archive-pending" : drift === "continued" ? "superseded" : "control-outcome-unknown");
    expect(await archive()).toMatchObject({ ok: false, capacity: "hold" });
    expect(archives()).toHaveLength(1);
  });

test.each(["approval", "reservation", "peer"])("changed %s during post-archive read blocks release", async drift => {
  const { archive, state, f, saved, file, archives } = await setup();
  state.before = call => {
    if (call.method !== "thread/read" || !state.archived) return;
    if (drift === "approval") f.state.question += "changed";
    if (drift === "peer") f.controller.peerBinding += "changed";
    if (drift === "reservation") {
      const data = readFileSync(file);
      unlinkSync(file);
      writeFileSync(file, data);
    }
  };
  expect(await archive()).toMatchObject({ ok: false, capacity: "hold" });
  expect(saved()).toEqual(state.intent);
  expect(archives()).toHaveLength(1);
});

test("the confirmed controller can recover a lost delivery result without repeating the start", async () => {
  const f = workerPassFixture(tree);
  f.controller.delivery = "pinned trial";
  await f.approve();
  await f.pass();
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("expected durable worker");
  const { host, handle, saved, calls } = deliveryNativeFixture(f, worker.handle);
  expect(await f.pass()).toMatchObject({ ok: false, capacity: "hold" });
  const recovered = await observeCrewDelivery(f.request, host);
  expect(recovered).toMatchObject({ ok: true, value: { kind: "delivered", capacity: "hold",
    turn: { handle, report: handle.reservation.launchKey } } });
  expect(saved()).toEqual([worker]);
  expect(calls.every(c => c.method !== "thread/archive" && "threadId" in c && c.threadId === handle.session.id)).toBeTrue();
  expect(f.calls.filter(call => call.method === "turn/start")).toHaveLength(1);
  expect(f.interrupts).toBeEmpty();
  if (!recovered.ok) throw Error(recovered.reason);
  expect(await archiveCrewDelivery(f.request, recovered.value, host)).toEqual({
    ok: true, value: { kind: "archived", capacity: "release", handle },
  });
  expect(calls.filter(c => c.method === "thread/archive")).toHaveLength(1);
});

const observationFaults: Record<string, (trial: Trial) => void> = {
  ...invalid, ...unsafe,
  interrupted: ({ f }) => { f.native.state.status = "interrupted"; },
  failed: ({ f }) => { f.native.state.status = "failed"; },
  "lost approval during read": ({ f, state }) => {
    state.before = call => {
      if (call.method === "thread/read" && call.includeTurns) f.state.active = false;
    };
  },
};

for (const [fault, change] of Object.entries(observationFaults)) {
  if (fault === "receipt") continue; // No caller-supplied receipt on this path.
  test("direct observation holds on " + fault, async () => {
    const trial = await setup();
    const { f, host, saved, archives, handle } = trial;
    change(trial);
    expect(await observeCrewDelivery(f.request, host)).toMatchObject({ ok: false, capacity: "hold" });
    expect(saved()).toEqual([{ state: fault === "later turn" ? "superseded" : "owned", handle }]);
    expect(archives()).toBeEmpty();
    expect(f.calls).toBeEmpty();
    expect(f.interrupts).toBeEmpty();
  });
}
