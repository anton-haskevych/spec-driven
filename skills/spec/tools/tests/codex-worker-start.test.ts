import { afterEach, beforeEach, expect, test } from "bun:test";
import { readWorkerReservations, reserveWorker } from "../crew/reservations";
import { recoverWorkerLaunch } from "./support/crew/simulated-reservations";
import type { ReservedWorker } from "../crew/reservations-document";
import { startCodexWorker } from "./support/runtime/codex/worker-start";
import { runtimeSession } from "./runtime-claim-factories";
import { startFixture } from "./codex-worker-start-fixture";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-start-"); });
afterEach(() => tree.cleanup());

test("a started worker owns exactly the acknowledged fresh session and turn, including after restart", async () => {
  const f = await startFixture(tree);
  const result = unwrap(await f.start());
  expect(result).toEqual({ reservation: f.reservation, session: f.session, turn: "first" });
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{ state: "owned", handle: result }]);
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls.filter(r => r.method.endsWith("/start"))).toHaveLength(2);
});

test("the first request carries the exact task, checkout, release, canonical skill, key and crew brief", async () => {
  const f = await startFixture(tree);
  unwrap(await f.start());
  expect(f.calls[0]).toEqual({ method: "thread/start", cwd: f.reservation.cwd, ephemeral: false });
  const naming = f.calls.find(r => r.method === "thread/name/set");
  expect(naming).toEqual({ method: "thread/name/set", threadId: "fresh", name: "alpha execute 1" });
  const task = f.calls.find(r => r.method === "turn/start")!;
  const { cwd, launchKey, revision } = f.reservation;
  const { text } = task.input[0];
  const skill = "/plugin/skills/spec/SKILL.md";
  expect(task).toEqual({ method: "turn/start", threadId: "fresh", input: [
    { type: "text", text }, { type: "skill", name: "spec", path: skill },
  ] });
  expect(JSON.parse(text.split("\n")[1]!)).toEqual({
    request: "execute alpha 1", cwd, branch: "feat/alpha", commit: f.launch.commit,
    launchKey, revision, skill, version: "2.0.0",
  });
  expect(text).toContain("Spec alpha · phase 1 · tree " + cwd);
  expect(text).toContain("Follow the project gates.");
});

test("a babysitter preserves the explicit hold and PR group throughout the launch", async () => {
  const f = await startFixture(tree, true);
  expect((await startCodexWorker(f.input, f.reservation, false, f.ports)).ok).toBeFalse();
  expect(f.calls).toEqual([]);
  unwrap(await f.start());
  const text = f.calls.find(r => r.method === "turn/start")!.input[0].text;
  expect(text).toContain("babysit alpha default hold");
  expect(text).toContain("Spec alpha · PR group default");
  expect(text).toContain("hold-for-review");
});

test("two launchers racing one reservation consume starting exactly once", async () => {
  const f = await startFixture(tree);
  const results = await Promise.all([f.start(), f.start()]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(f.calls.filter(r => r.method === "thread/start")).toHaveLength(1);
  expect(f.calls.filter(r => r.method === "turn/start")).toHaveLength(1);
});

test("stale, altered and consumed reservations never contact a native host", async () => {
  const f = await startFixture(tree);
  for (const changes of [{ slot: 2 }, { launchKey: "stale" }, { source: { runtime: "codex" as const, key: "other" } }]) {
    expect((await startCodexWorker(f.input, { ...f.reservation, ...changes }, false, f.ports)).ok).toBeFalse();
  }
  unwrap(await recoverWorkerLaunch(f.ctx, { state: "starting", reservation: f.reservation }));
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

type Fixture = Awaited<ReturnType<typeof startFixture>>;

const refusals: Record<string, (f: Fixture) => void> = {
  generation: f => { f.capacity.generation = "new"; },
  authority: f => { f.ports.read = async () => ({ ok: false, reason: "unavailable" }); },
  owner: f => { f.sample.run.runner = "other"; },
  pause: f => { f.sample.run.state = "paused"; },
  held: f => { f.sample.held = [f.reservation.target]; },
  capacity: f => { f.capacity.otherMachineWorkers = 6; },
  cap: f => { f.sample.run.caps.workers = 0; },
  coverage: f => { f.evidence.snapshot.coverage = []; },
  installation: f => { f.evidence.installation.skill = "/elsewhere"; },
  checkout: f => { f.evidence.clean = false; },
  busy: f => { f.evidence.snapshot.sessions = [runtimeSession(f.session, { status: "busy", cwd: f.reservation.cwd })]; },
};

for (const [label, change] of Object.entries(refusals)) {
  test("no transport after a change in " + label, async () => {
    const f = await startFixture(tree);
    change(f);
    expect((await f.start()).ok).toBeFalse();
    expect(f.calls).toEqual([]);
    expect(unwrap(await readWorkerReservations({ ...f.ctx, refresh: async () => ({
      ok: true, value: { ...f.capacity, generation: "one" },
    }) }))).toEqual([{ state: "starting", reservation: f.reservation }]);
  });
}

for (const method of ["thread/start", "thread/name/set", "turn/start", "thread/items/list"]) {
  test("a missing " + method + " acknowledgement preserves progress across a retry", async () => {
    const f = await startFixture(tree);
    const send = f.ports.request;
    const saved: ReservedWorker[] = [];
    f.ports.request = async (r, signal) => {
      saved.push(...unwrap(await readWorkerReservations(f.ctx)));
      const result = await send(r, signal);
      if (r.method === method) throw Error("disconnected");
      return result;
    };
    expect((await f.start()).ok).toBeFalse();
    const pending = { state: "outcome-unknown", reservation: f.reservation } as const;
    const expected = method === "thread/start" ? pending : { ...pending, session: f.session };
    expect(saved[0]).toEqual(pending);
    expect(saved.at(-1)).toEqual(expected);
    expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([expected]);
    const calls = f.calls.length;
    expect((await f.start()).ok).toBeFalse();
    expect(f.calls).toHaveLength(calls);
    expect((await reserveWorker(f.ctx, f.sample.authorizedOffers[0]!.request)).ok).toBeFalse();
  });
}

test("a silent authority reader cannot keep the lease or begin transport after cancellation", async () => {
  const f = await startFixture(tree);
  const cancel = new AbortController();
  f.ports.cancel = cancel.signal;
  f.ports.read = async () => {
    cancel.abort();
    return new Promise(() => {});
  };
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{ state: "starting", reservation: f.reservation }]);
});

test("a stalled host is bounded and cancellation cannot advance the launch after a late reply", async () => {
  const f = await startFixture(tree);
  const cancel = new AbortController();
  f.ports.cancel = cancel.signal;
  const send = f.ports.request;
  const held = Promise.withResolvers<void>();
  f.ports.request = async (r, signal) => {
    const result = await send(r, signal);
    cancel.abort();
    await held.promise;
    return result;
  };
  expect((await f.start()).ok).toBeFalse();
  held.resolve();
  await Bun.sleep(0);
  expect(f.calls).toHaveLength(1);
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{ state: "outcome-unknown", reservation: f.reservation }]);
});

for (const [label, change] of Object.entries({
  ...refusals,
  "release drift": (f: Fixture) => { f.evidence.installation.version = "3"; },
  "changed brief": (f: Fixture) => { f.launch.notes.push("replacement"); },
  "source drift": (f: Fixture) => { f.ports.source.key = "replacement"; },
})) {
  test("rechecks " + label + " before turn dispatch", async () => {
    const f = await startFixture(tree);
    const send = f.ports.request;
    f.ports.request = async (r, signal) => {
      const reply = await send(r, signal);
      if (r.method === "thread/name/set") change(f);
      return reply;
    };
    expect((await f.start()).ok).toBeFalse();
    expect(f.calls.some(r => r.method === "thread/name/set")).toBeTrue();
    expect(f.calls.some(r => r.method === "turn/start")).toBeFalse();
  });
}

for (const changes of [
  { parentThreadId: "parent" }, { forkedFromId: "fork" }, { attachedToThreadId: "other" }, { cwd: "/other" },
  { threadSource: "subagent" }, { source: { subAgent: {} } }, { id: " " }, { ephemeral: true },
]) {
  test("rejects an unverified thread/start root " + JSON.stringify(changes), async () => {
    const f = await startFixture(tree);
    Object.assign(f.root, changes);
    expect((await f.start()).ok).toBeFalse();
    expect(f.calls).toHaveLength(1);
    expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{ state: "outcome-unknown", reservation: f.reservation }]);
  });
}

test("an already observed independent session in another checkout cannot become this worker", async () => {
  const f = await startFixture(tree);
  f.evidence.snapshot.sessions = [runtimeSession(f.session)];
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls).toHaveLength(1);
});

test("a concurrent reconciliation after thread creation prevents the first turn", async () => {
  const f = await startFixture(tree);
  const send = f.ports.request;
  const { reservation, session } = f;
  const replacement = { reservation, session, turn: "elsewhere" };
  f.ports.request = async (r, signal) => {
    const result = await send(r, signal);
    if (r.method === "thread/name/set") {
      unwrap(await recoverWorkerLaunch(f.ctx, { state: "outcome-unknown", reservation, session }, { kind: "created", ...replacement }));
    }
    return result;
  };
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls.some(r => r.method === "turn/start")).toBeFalse();
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{ state: "owned", handle: replacement }]);
});

for (const change of ["prior turn", "wrong thread", "no id", "wrong turn", "other prompt", "continuation", "incomplete"]) {
  test("unverified native receipt keeps the reservation pending for " + change, async () => {
    const f = await startFixture(tree);
    const send = f.ports.request;
    f.ports.request = async (r, signal) => {
      const result = await send(r, signal);
      if (change === "wrong thread" && r.method === "thread/read") return { ok: true, value: { thread: { id: "elsewhere" } } };
      if (change === "no id" && r.method === "turn/start") return { ok: true, value: { turn: { status: "inProgress" } } };
      if (change === "other prompt" && r.method === "turn/start") r.input[0].text += " changed";
      if (r.method !== "thread/turns/list") return result;
      const after = f.calls.some(r => r.method === "turn/start");
      const other = { id: "other", status: "completed" };
      if (change === "prior turn" && !after) return { ok: true, value: { data: [other], nextCursor: null } };
      if (!after) return result;
      if (change === "wrong turn") return { ok: true, value: { data: [other], nextCursor: null } };
      if (change === "continuation") return { ok: true, value: { data: [other, f.ack], nextCursor: null } };
      if (change === "incomplete") return { ok: true, value: { data: [f.ack], nextCursor: "more" } };
      return result;
    };
    expect((await f.start()).ok).toBeFalse();
    expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([{
      state: "outcome-unknown", reservation: f.reservation, session: f.session,
    }]);
    const attempted = f.calls.some(r => r.method === "turn/start");
    expect(attempted).toBe(change !== "prior turn" && change !== "wrong thread");
  });
}
