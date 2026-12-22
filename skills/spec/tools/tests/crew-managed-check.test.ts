import { afterEach, beforeEach, expect, test } from "bun:test";
import { unlinkSync } from "node:fs";
import { stateDirIn } from "../core/git";
import { managedCheck, managedTick } from "./support/crew/managed-tick";
import { managedWait } from "./support/crew/managed-wait";
import { managedWorldReader } from "./support/crew/managed-world";
import { readWorkerReservations } from "../crew/reservations";
import type { WorkerObservation } from "../crew/worker-observation";
import { observeWorker } from "../runtime/codex/worker-observe";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { observer } from "./crew-observer-fixture";
import { fixture, offer, unwrap, world } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { fakeClock } from "./fake-clock";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-managed-check-"); });
afterEach(() => tree.cleanup());

test.each(["claude", "codex"])("%s reports the review hold even without a startable choice", async host => {
  const f = worldFixture(tree, { sitter: true });
  f.choice.host = host;
  f.sample.checkouts[0]!.pr!.labels = ["hold-for-review"];
  for (const choices of [[f.choice], []]) {
    expect(await scheduleWorld(f.input, choices, f.deps)).toMatchObject({
      ok: true, value: [], check: { kind: "review", reviews: [{ spec: "alpha", group: "A", number: 13 }] },
    });
  }
  expect([...f.calls, ...f.launched, ...await f.stored()]).toEqual([]);
});

test("an empty tick distinguishes idle capacity from an unresolved launch", async () => {
  const sample = world();
  const f = fixture(tree, sample);
  expect(await managedTick(f.input, f.ports)).toMatchObject({ ok: true, value: [], check: { kind: "idle" } });
  Object.assign(sample, world(offer("alpha")));
  f.ports.launch = async () => undefined;
  expect(await f.tick()).toMatchObject([{ state: "outcome-unknown" }]);
  expect(await managedTick(f.input, f.ports)).toMatchObject({
    ok: true, value: [], check: { kind: "reconcile", workers: [{ worker: { state: "outcome-unknown" } }] },
  });
});

const children = { foreground: "clear", yielded: "clear", descendants: "clear" } as const;
const options = () => ({ clock: fakeClock(), intervalMs: 20, timeoutMs: 45 });

async function started(host: string, sitter = false) {
  const f = worldFixture(tree, { sitter });
  f.choice.host = host;
  unwrap(await f.tick());
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("expected one owned worker");
  const read = managedWorldReader([], f.deps.read);
  const before = [...f.calls, ...f.launched];
  const unchanged = async () => {
    expect(await f.stored()).toEqual([worker]);
    expect([...f.calls, ...f.launched]).toEqual(before);
  };
  return { ...f, read, worker, handle: worker.handle, unchanged };
}

for (const host of ["claude", "codex"]) {
  test(host + " checks live work at capacity, wakes for approval, then reports the handoff without releasing", async () => {
    const f = await started(host);
    const { handle } = f;
    const { port, calls } = observer(handle, {}, { attention: "approval" }, {
      activity: "completed", children, completion: {
        handle, text: "Crew: needs you 0 · next nothing",
        facts: { kind: "execute", tree: handle.reservation.cwd, dirty: false, pushed: true, handedOff: true, claimLive: false },
      },
    });
    const observers = [port];
    const timing = options();
    const wake = unwrap(await managedWait(f.input, { read: f.read, observers }, timing));
    expect(wake).toMatchObject({ settled: true, value: { kind: "attention", workers: [{ reason: "approval" }] } });
    expect(timing.clock.sleeps).toEqual([20]);
    expect(await scheduleWorld(f.input, [f.choice], { ...f.deps, observers })).toMatchObject({
      ok: true, value: [], check: { kind: "close-out", workers: [{ capacity: "hold", verdict: { kind: "ok" } }] },
    });
    expect(calls).toEqual([handle, handle, handle]);
    await f.unchanged();
  });

  test(host + " cannot close a held PR from a final line and a negative claim flag", async () => {
    const f = await started(host, true);
    const { handle } = f;
    const { port } = observer(handle, {
      activity: "completed", children, completion: {
        handle, text: "Merged #13 alpha A", facts: { kind: "babysit", claimLive: false },
      },
    });
    expect(unwrap(await managedCheck(f.input, { read: f.read, observers: [port] }))).toMatchObject({
      kind: "attention", workers: [{ capacity: "hold", kind: "attention" }],
    });
    await f.unchanged();
  });

  test(host + " keeps a live PR claim through the heartbeat while a missing observer wakes immediately", async () => {
    const f = await started(host, true);
    const { handle } = f;
    const { port } = observer(handle, {
      activity: "completed", children, completion: { handle, text: "done", facts: { kind: "babysit", claimLive: true } },
    });
    const timing = options();
    expect(unwrap(await managedWait(f.input, { read: f.read, observers: [port] }, timing))).toMatchObject({
      settled: false, value: { kind: "wait", workers: [{ verdict: { kind: "waiting", claim: "pr-A" } }] },
    });
    expect(timing.clock.sleeps).toEqual([20, 20, 5]);
    const missing = options();
    expect(unwrap(await managedWait(f.input, { read: f.read }, missing))).toMatchObject({
      settled: true, value: { kind: "reconcile", workers: [{ worker: f.worker, capacity: "hold" }] },
    });
    expect(missing.clock.sleeps).toEqual([]);
    await f.unchanged();
  });
}

test("a mixed roster routes identical session IDs by saved source and turn, preserving the healthy row", async () => {
  const job = offer("beta");
  job.request.source = { runtime: "claude", key: "home" };
  const f = fixture(tree, world(offer("alpha"), job));
  f.ports.launch = async reservation => ({ kind: "created", reservation, session: { source: reservation.source, id: "same" }, turn: "one" });
  await f.tick();
  const rows = unwrap(await readWorkerReservations(f.ctx));
  const [codex, claude] = rows;
  if (codex?.state !== "owned" || claude?.state !== "owned") throw Error("expected both workers");
  const { read } = f.ports;
  f.ports.read = async (...args) => {
    const result = await read(...args);
    if (result.ok) result.value.observerSources = [claude.handle.reservation, codex.handle.reservation];
    return result;
  };
  const healthy = observer(claude.handle, {});
  const lost = observer(codex.handle);
  const other = observer({ ...codex.handle, turn: "other" }, {});
  f.ports.observers = [other.port, healthy.port, lost.port];
  expect(await managedTick(f.input, f.ports)).toMatchObject({ ok: true, value: [], check: {
    workers: [{ kind: "attention", reason: "ownership unverified" }, { kind: "wait", worker: claude }],
  } });
  expect(other.calls).toEqual([]);
  expect(healthy.calls).toEqual([claude.handle]);
  expect(lost.calls).toEqual([codex.handle]);
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual(rows);
});

test.each(["failed", "interrupted", "unknown"] as const)("a worker with %s activity wakes without release", async activity => {
  const f = await started("claude");
  const sample: Partial<WorkerObservation> = { activity, children };
  const { port } = observer(f.handle, sample);
  const result = unwrap(await managedWait(f.input, { read: f.read, observers: [port] }, options()));
  expect(result).toMatchObject({ settled: true, value: { kind: "attention", workers: [{ capacity: "hold" }] } });
  await f.unchanged();
});

test.each(["reservation", "coverage", "controller"])("lost %s during observation cannot return a clean check", async loss => {
  const f = await started("codex");
  const { port } = observer(f.handle, {});
  const observe = port.observe;
  port.observe = async (...args) => {
    if (loss === "reservation") unlinkSync(stateDirIn(f.ctx.repository, "crew", "reservations.json"));
    if (loss === "coverage") f.sample.inputs.snapshot.coverage = [];
    if (loss === "controller") f.sample.current.generation = "next";
    return observe(...args);
  };
  expect((await managedCheck(f.input, { read: f.read, observers: [port] })).ok).toBeFalse();
  if (loss !== "reservation") await f.unchanged();
});

test.each(["deployment", "stale", "cap", "gate"])("%s blocks a start without implying a review hold", async reason => {
  const f = worldFixture(tree, { sitter: reason !== "gate", gate: reason === "gate" });
  const pr = f.sample.checkouts[0]!.pr;
  if (pr && reason === "deployment") pr.deployment = "held";
  if (pr && reason === "stale") {
    pr.labels = ["hold-for-review"];
    pr.headRefOid = "f".repeat(40);
  }
  if (reason === "cap") f.sample.caps.babysitters = 0;
  expect(await f.tick()).toMatchObject({ ok: true, value: [], check: { kind: "blocked", reviews: [] } });
  expect([...f.calls, ...f.launched, ...await f.stored()]).toEqual([]);
});

test.each(["absent", "revision", "duplicate"])("worker source change (%s) cannot prove activity", async loss => {
  const f = await started("codex");
  const { port, calls } = observer(f.handle, {});
  const { snapshot } = f.sample.inputs;
  if (loss === "absent") snapshot.coverage = snapshot.coverage.map(c =>
    c.source.runtime === "codex" ? { source: c.source, state: "verified-absent" } : c);
  if (loss === "revision") f.sample.installations[1]!.revision = "sha256:" + "7".repeat(64);
  if (loss === "duplicate") f.sample.installations = [...f.sample.installations, f.sample.installations[1]!];
  expect(unwrap(await managedCheck(f.input, { read: f.read, observers: [port] }))).toMatchObject({
    kind: "reconcile", workers: [{ worker: f.worker, capacity: "hold" }],
  });
  expect(calls).toEqual([]);
  await f.unchanged();
});

test.each(["claude", "codex"])("a known %s worker whose slot vanished before the next tick cannot be replayed", async host => {
  const f = await started(host);
  const before = [...f.launched, ...f.calls];
  const { port, calls } = observer(f.handle, {});
  unlinkSync(stateDirIn(f.ctx.repository, "crew", "reservations.json"));
  const result = await scheduleWorld(f.input, [f.choice], { ...f.deps, observers: [port] });
  expect(result.ok).toBeFalse();
  expect(calls).toEqual([]);
  expect([...f.launched, ...f.calls]).toEqual(before);
  expect(await f.stored()).toEqual([]);
});

test.each([["waitingOnApproval", "approval"], ["waitingOnUserInput", "input"]] as const)(
  "the managed caller follows %s on the assigned turn only", async (flag, reason) => {
    const f = await started("codex");
    const native = reconnectFixture(f);
    native.state.loaded = true;
    native.state.flags = [flag];
    const { handle, read } = f;
    const reads = { handle, read: native.ports.request, ...native.ports.evidence(handle) };
    const check = () => managedCheck(f.input, { read, observers: [{
      handle, observe: (current, signal) => observeWorker(current, reads, signal),
    }] });
    expect(unwrap(await check()).workers).toMatchObject([{
      kind: "attention", reason, worker: f.worker, capacity: "hold",
    }]);
    native.state.later = true;
    const later = unwrap(await check()).workers[0];
    expect(later).toMatchObject({ kind: "attention", reason: "unowned continuation",
      worker: { state: "superseded", handle }, capacity: "hold" });
    expect(later).not.toHaveProperty("question");
    await f.unchanged();
  });
