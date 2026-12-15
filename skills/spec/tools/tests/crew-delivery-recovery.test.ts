import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateDirIn } from "../core/git";
import { deliveryNativeFixture, pendingDeliveryFixture } from "./crew-delivery-archive-fixture";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { otherCodexSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("delivery-recovery-"); });
afterEach(() => tree.cleanup());

async function missed(method: "turn/start" | "thread/items/list" | "seed" = "turn/start") {
  const f = workerPassFixture(tree);
  f.controller.delivery = "private";
  await f.approve();
  const seeded = method === "seed" ? await pendingDeliveryFixture(f) : undefined;
  if (!seeded) {
    const send = f.ports.codex.request;
    f.ports.codex.request = async (call, signal) => {
      const reply = await send(call, signal);
      if (call.method === method) throw Error("lost reply");
      return reply;
    };
    expect(await f.pass()).toMatchObject({ ok: false, capacity: "hold" });
  }
  const [partial] = await f.stored();
  if (partial?.state !== "outcome-unknown" || !partial.session) throw Error("missing partial session");
  const handle = { reservation: partial.reservation, session: partial.session, turn: f.ack.id };
  const trial = seeded ?? deliveryNativeFixture(f, handle);
  const before = readFileSync(trial.file, "utf8");
  f.request.action = "resume";
  f.controller.originalTurn = f.controller.selectionId = "later";
  const resume = () => f.pass(trial.host.rpc);
  return { ...trial, f, before, partial, resume };
}

test.each(["turn/start", "thread/items/list"] as const)(
  "recover a missed %s reply from the exact completed delivery without dispatch or control", async method => {
    const { resume, handle, f, calls } = await missed(method);
    const owned = { state: "owned", handle } as const;
    const expected: Awaited<ReturnType<typeof resume>> = {
      ok: true, value: { kind: "reconcile", capacity: "hold", attempts: [], remaining: [owned] },
    };
    expect(await resume()).toEqual(expected);
    expect(await f.stored()).toEqual([owned]);
    expect(readdirSync(stateDirIn(f.controller.common)).some(name => name.endsWith(".worker"))).toBeFalse();
    expect(calls.some(c => c.method === "thread/read" && c.includeTurns)).toBeTrue();
    expect(calls.every(c => "threadId" in c && c.threadId === handle.session.id && c.method !== "thread/archive")).toBeTrue();
    const count = calls.length;
    expect(await resume()).toEqual(expected);
    expect(calls).toHaveLength(count);
    expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
    expect(f.interrupts).toBeEmpty();
  });

async function recovered(method: "turn/start" | "seed" = "turn/start") {
  const trial = await missed(method);
  const { f, handle, host, state, resume } = trial;
  const held: Extract<Awaited<ReturnType<typeof resume>>, { ok: true }>["value"] = {
    kind: "reconcile", capacity: "hold", remaining: [{ state: "owned", handle }], attempts: [],
  };
  expect(await resume()).toEqual({ ok: true, value: held });
  const next = workerPassFixture(tree);
  next.controller.delivery = f.controller.delivery;
  next.controller.originalTurn = next.controller.selectionId = "later";
  next.world.board = f.world.board;
  const reconcile = () => next.pass(host.rpc, "reconcile");
  const archived = () => {
    state.archived = true;
    const { snapshot } = f.sample.inputs;
    snapshot.sessions = snapshot.sessions.filter(row => row !== trial.live);
  };
  return { ...trial, next, reconcile, archived, held };
}

test.each(["turn/start", "seed"] as const)("only an independent archive and a fresh reconciliation free the accepted slot after restart (%s)", async method => {
  const { f, next, reconcile, archived, calls, saved, handle, held, resume, state } = await recovered(method);
  expect(await reconcile()).toEqual({ ok: true, value: held });
  archived();
  state.listed = false;
  expect(await reconcile()).toEqual({ ok: true, value: held });
  state.listed = true;
  expect(await resume()).toEqual({ ok: true, value: held });
  expect(saved()).toEqual(held.remaining);
  expect(await reconcile()).toEqual({ ok: true, value: {
    kind: "reconciled", capacity: "release", attempts: [], remaining: [], handle,
  } });
  expect(saved()).toBeUndefined();
  expect(calls.some(c => c.method === "thread/list")).toBeTrue();
  expect(calls.some(c => c.method === "thread/archive")).toBeFalse();
  expect(next.calls).toBeEmpty();
  expect(await reconcile()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(method === "seed" ? 0 : 1);
});

function marker(prefix: string) {
  const dir = stateDirIn(tree.root);
  const files = readdirSync(dir).filter(file => file.startsWith(prefix));
  if (files.length !== 1 || !files[0]) throw Error("missing " + prefix);
  return join(dir, files[0]);
}

type Recovered = Awaited<ReturnType<typeof recovered>>;
const unsafeArchive: Record<string, (trial: Recovered) => void> = {
  "lost approval": () => unlinkSync(marker("crew-confirm-")),
  "lost receipt": () => unlinkSync(marker("crew-delivery-")),
  "locked receipt": () => writeFileSync(marker("crew-delivery-") + ".lock", "other"),
  "locked reservation": ({ file }) => writeFileSync(file + ".lock", "other"),
  "malformed receipt": () => writeFileSync(marker("crew-delivery-"), "{}"),
  "replaced reservation": ({ file }) => {
    const saved = readFileSync(file);
    unlinkSync(file);
    writeFileSync(file, saved);
  },
  "changed controller": ({ next }) => { next.controller.peerBinding = "another"; },
  "changed registry": ({ next }) => { next.registry.identity = "other"; },
  "changed trial": ({ next }) => { next.controller.delivery = "other"; },
  "unavailable history": ({ host }) => { host.rpc = async () => ({ ok: false, reason: "offline" }); },
  "different thread": ({ root }) => { root.createdAt++; },
  "different answer": ({ final }) => { final.id = "other"; },
  "late tool": ({ items }) => { items.splice(1, 0, { type: "commandExecution", id: "cmd" }); },
  "lost archive on last read": ({ state }) => {
    state.before = call => { if (call.method === "thread/list" && state.histories === 2) state.listed = false; };
  },
  "publication during final read": ({ state, f }) => {
    state.before = call => {
      if (call.method === "thread/read" && state.histories === 2)
        f.sample.inputs.plans = { ...f.sample.inputs.plans, pending: 1 };
    };
  },
  "authority lost on last read": ({ state, next }) => {
    state.before = call => { if (call.method === "thread/read" && state.histories === 2) next.state.active = false; };
  },
};

for (const [name, change] of Object.entries(unsafeArchive)) {
  test("reconciliation preserves the accepted slot on " + name, async () => {
    const trial = await recovered("seed");
    trial.archived();
    change(trial);
    const result = await trial.reconcile();
    expect(result.ok ? result.value : result).toMatchObject({ capacity: "hold" });
    expect(trial.saved()).toEqual(trial.held.remaining);
    expect(trial.calls.some(call => call.method === "thread/archive")).toBeFalse();
    expect(trial.f.calls).toBeEmpty();
    expect(trial.next.calls).toBeEmpty();
    expect(trial.next.interrupts).toBeEmpty();
  });
}

test("a continuation on the last archive read permanently supersedes the recovered delivery", async () => {
  const { archived, state, f, reconcile, handle, saved } = await recovered();
  archived();
  state.before = call => { if (call.method === "thread/read" && state.histories === 2) f.native.state.later = true; };
  const superseded = [{ state: "superseded" as const, handle }];
  expect(await reconcile()).toMatchObject({ value: { capacity: "hold", remaining: superseded } });
  f.native.state.later = false;
  expect(await reconcile()).toMatchObject({ ok: false, capacity: "hold" });
  expect(saved()).toEqual(superseded);
});

test("a recovered handle without the original dispatch evidence never grants release", async () => {
  const { resume, f, state, host, handle, saved, calls } = await missed();
  unlinkSync(marker("crew-delivery-"));
  expect(await resume()).toMatchObject({ value: { capacity: "hold", remaining: [{ state: "owned", handle }] } });
  state.archived = true;
  f.sample.inputs.snapshot.sessions = f.sample.inputs.snapshot.sessions.slice(0, 1);
  calls.length = 0;
  expect(await f.pass(host.rpc, "reconcile")).toMatchObject({ value: { capacity: "hold" } });
  expect(calls).toBeEmpty();
  expect(saved()).toEqual([{ state: "owned", handle }]);
});

test("reconciliation cannot consume a fresh dispatch approval", async () => {
  const f = workerPassFixture(tree);
  f.controller.delivery = "private";
  await f.approve();
  expect(await f.pass(async () => { throw Error("unexpected read"); }, "reconcile")).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.calls).toBeEmpty();
  expect(await f.stored()).toBeEmpty();
  expect(readdirSync(stateDirIn(tree.root)).sort()).toEqual(["crew", "crew-machine.json"]);
});

test("a missing reservation cannot reopen the queue while the delivery receipt remains", async () => {
  const { file, archived, reconcile, next } = await recovered();
  archived();
  unlinkSync(file);
  expect(await reconcile()).toMatchObject({ ok: false, capacity: "hold" });
  expect(await next.pass()).toMatchObject({ ok: false, capacity: "hold" });
  expect(next.calls).toBeEmpty();
});

test("a matching native reply cannot supply a missing saved session", async () => {
  const { file, partial, calls, resume } = await missed();
  const saved = { state: partial.state, reservation: partial.reservation };
  const before = JSON.stringify({ schemaVersion: 1, workers: [saved] });
  writeFileSync(file, before);
  expect(await resume()).toEqual({ ok: true, value: {
    kind: "reconcile", capacity: "hold", attempts: [], remaining: [saved],
  } });
  expect(calls).toBeEmpty();
  expect(readFileSync(file, "utf8")).toBe(before);
});

type Trial = Awaited<ReturnType<typeof missed>>;
const invalid: Record<string, (trial: Trial) => void> = {
  "no active worker": ({ f }) => { f.sample.inputs.snapshot.sessions = f.sample.inputs.snapshot.sessions.slice(0, 1); },
  "another source": ({ live }) => { live.ref.source = otherCodexSource; },
  "busy worker": ({ live }) => { live.status = "busy"; },
  "different worker": ({ root }) => { root.id = "another"; },
  "different checkout": ({ root }) => { root.cwd += "-other"; },
  "different name": ({ root }) => { root.name += " other"; },
  "missing proof": ({ host }) => { host.rpc = async () => ({ ok: false, reason: "offline" }); },
  "empty thread": ({ host }) => { host.rpc = async () => ({ ok: true, value: { data: [], nextCursor: null } }); },
  "running turn": ({ f }) => { f.native.state.status = "inProgress"; },
  "different turn": ({ state, f }) => {
    state.before = call => { if (call.method === "thread/items/list") f.ack.id = "replaced"; };
  },
  "later user turn": ({ f }) => { f.native.state.later = true; },
  "continuation on last read": ({ state, f }) => {
    state.before = call => { if (call.method === "thread/read" && call.includeTurns) f.native.state.later = true; };
  },
  "changed input": ({ user }) => { user.content[0].text += " other"; },
  "changed skill": ({ user }) => { user.content[1].path += "-other"; },
  "changed launch key": ({ f, final }) => { final.text = f.native.state.report = "other"; },
  "different final message": ({ final }) => { final.id = "other"; },
  "tool activity": ({ items }) => { items.splice(1, 0, { type: "commandExecution", id: "tool" }); },
  "another user message": ({ f, user }) => { f.native.state.actions.push({ ...user, id: "second" }); },
  "controller lost on last read": ({ f, state }) => {
    state.before = call => { if (call.method === "thread/read" && call.includeTurns) f.state.active = false; };
  },
  "registry replaced": ({ f, state }) => { state.before = () => { f.registry.identity = "other"; }; },
  "controller lost": ({ f, state }) => { state.before = () => { f.state.active = false; }; },
  "checkout dirty": ({ f, state }) => { state.before = () => { f.sample.checkouts[0]!.clean = false; }; },
  "reservation replaced": ({ file, state, before }) => {
    state.before = () => { unlinkSync(file); writeFileSync(file, before); };
  },
};
for (const [name, change] of Object.entries(invalid)) {
  test("missed delivery keeps the partial hold on " + name, async () => {
    const trial = await missed("seed");
    const { f, file, before, calls, resume } = trial;
    change(trial);
    const result = await resume();
    expect(result.ok ? result.value : result).toMatchObject({ capacity: "hold" });
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(calls.every(c => c.method !== "thread/archive")).toBeTrue();
    expect(f.calls).toBeEmpty();
    expect(f.interrupts).toBeEmpty();
  });
}
