import { afterEach, beforeEach, expect, test } from "bun:test";
import { managedTick, type ManagedTickPorts } from "./support/crew/managed-tick";
import { readWorkerReservations } from "../crew/reservations";
import { scheduleWorkers } from "./support/runtime/codex/worker-schedule";
import { scheduleFixture } from "./codex-worker-start-fixture";
import { offer, unwrap, world } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-schedule-"); });
afterEach(() => tree.cleanup());

function scheduler(sitter = false) {
  const f = scheduleFixture(tree, sitter);
  const schedulerReads: string[] = [];
  const tick: ManagedTickPorts = {
    ...f.tick,
    read: async (sample, verify, request) => {
      schedulerReads.push(request?.target.spec ?? "snapshot");
      return f.tick.read(sample, verify, request);
    },
  };
  const run = async () => unwrap(await scheduleWorkers(f.input, tick, f.ports));
  const stored = async () => unwrap(await readWorkerReservations(f.ctx));
  return { ...f, schedulerReads, run, stored };
}

test.each(["execute", "babysit"])("the scheduler accepts the exact persisted Codex %s turn once", async kind => {
  const f = scheduler(kind === "babysit");
  const attempts = await f.run();
  expect(attempts.map(a => a.state)).toEqual(["owned"]);
  expect(f.schedulerReads).toEqual(["snapshot", "alpha"]);
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("missing owned worker");
  const { reservation, session, turn } = worker.handle;
  expect(attempts).toEqual([{ state: "owned", reservation }]);
  expect(session).toEqual(f.session);
  expect(turn).toBe(f.ack.id);
  expect(reservation.target).toEqual(f.job.request.target);
  const task = f.calls.find(call => call.method === "turn/start");
  expect(task?.input[0].text).toContain(kind === "babysit" ? "babysit alpha default hold" : "execute alpha 1");
  expect(await f.run()).toEqual([]);
  expect(f.calls.filter(r => r.method.endsWith("/start"))).toHaveLength(2);
  expect(f.launched).toEqual([]);
});

test("a Codex controller routes mixed offers by worker source and reconciles Claude proofs", async () => {
  const f = scheduler();
  f.input.expected.owner.session.source = f.ports.source;
  const claude = offer("beta");
  claude.request.source = { runtime: "claude", key: "home" };
  Object.assign(f.sample, world(f.job, claude));
  expect((await f.run()).map(a => a.state)).toEqual(["owned", "owned"]);
  expect(f.launched.map(r => r.target.spec)).toEqual(["beta"]);
  expect(f.schedulerReads).toEqual(["snapshot", "alpha", "beta", "snapshot"]);
  const workers = await f.stored();
  expect(workers.map(w => w.state === "owned" && w.handle.session.source.runtime)).toEqual(["codex", "claude"]);
  expect(await f.run()).toEqual([]);
});

test.each(["thread/start", "turn/start"] as const)("lost %s preserves the reservation and halts the tick", async method => {
  const f = scheduler();
  Object.assign(f.sample, world(f.job, offer("beta")));
  f.sample.run.caps.workers = 1;
  const request = f.ports.request;
  f.ports.request = async (call, signal) => {
    const response = await request(call, signal);
    if (call.method === method) throw Error("lost response");
    return response;
  };
  const attempts = await f.run();
  expect(attempts.map(a => a.state)).toEqual(["unconfirmed"]);
  expect(f.schedulerReads).toEqual(["snapshot", "alpha"]);
  const [worker] = await f.stored();
  if (worker?.state !== "outcome-unknown") throw Error("missing pending reservation");
  expect(worker.reservation.slot).toBe(1);
  expect(worker.session).toEqual(method === "turn/start" ? f.session : undefined);
  expect(await f.run()).toEqual([]);
  expect(f.calls.filter(r => r.method === method)).toHaveLength(1);
  expect(f.launched).toEqual([]);
});

test("cancelled before transport holds starting and prevents a second offer in the tick", async () => {
  const f = scheduler();
  Object.assign(f.sample, world(f.job, offer("beta")));
  f.ports.cancel = AbortSignal.abort();
  expect((await f.run()).map(a => a.state)).toEqual(["unconfirmed"]);
  expect(await f.stored()).toMatchObject([{ state: "starting", reservation: { target: f.job.request.target } }]);
  expect(f.calls).toEqual([]);
  expect(f.launched).toEqual([]);
});

test.each(["throw", "stale", "other-source"])("an owned start with %s cannot become a fresh launch proof", async failure => {
  const f = scheduler();
  const ports: ManagedTickPorts = {
    ...f.tick,
    startOwned: { async codex(_ctx, reservation) {
      if (failure === "throw") throw Error("transport error");
      if (failure === "stale") reservation.launchKey = "another";
      const session = failure === "other-source" ? { ...f.session, source: { ...f.session.source, key: "other" } } : f.session;
      return { ok: true, value: { reservation, session, turn: f.ack.id } };
    } },
  };
  const attempts = unwrap(await managedTick(f.input, ports));
  expect(attempts.map(a => a.state)).toEqual(["unconfirmed"]);
  expect((await f.stored()).map(w => w.state)).toEqual(["starting"]);
  expect(f.launched).toEqual([]);
});
