import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { readWorkerReservations, reserveWorker, type RunCapacity } from "../crew/reservations";
import { recoverWorkerLaunch, type SimulatedContext } from "./support/crew/simulated-reservations";
import { controlReservedWorker, inspectReservedWorker, type WorkerControlPort } from "./support/crew/worker-control";
import type { OwnedWorker } from "../crew/worker-ownership";
import { fixture } from "./crew-control-fixture";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let file: string;
let ctx: SimulatedContext;
let run: RunCapacity;
let owned: OwnedWorker;
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

beforeEach(async () => {
  tree = createTree("crew-control-");
  file = join(tree.root, "spec-board/crew/reservations.json");
  run = {
    repository: realpathSync(tree.root), run: "board", generation: "run-1",
    capsAfterUnreservedWork: { workers: 1, babysitters: 1 }, otherMachineWorkers: 0,
  };
  ctx = { ...run, projectDir: "/project", runner: gitStub({ commonDir: tree.root }), refresh: async () => ok(run) };
  const source = { runtime: "codex", key: "home" } as const;
  const start = unwrap(await reserveWorker(ctx, {
    target: { kind: "execute", spec: "alpha", id: "3b" }, machine: "mac", user: "anton",
    source, cwd: "/work/alpha", revision: "sha256:" + "a".repeat(64),
  }));
  const handle = { reservation: start.reservation, session: { source, id: "worker" }, turn: "first" };
  unwrap(await recoverWorkerLaunch(ctx, start, { kind: "created", ...handle }));
  owned = { state: "owned", handle };
});
afterEach(() => tree.cleanup());

async function saved(): Promise<OwnedWorker> {
  const [worker] = unwrap(await readWorkerReservations(ctx));
  if (!worker || !("handle" in worker)) throw Error("missing owned worker");
  return worker;
}

test("archive persists the exact intent first, then releases only after another full observation", async () => {
  const { port, state, calls } = fixture(owned);
  const control = port.control;
  let during: unknown;
  port.control = async (request, signal) => {
    during = { snapshot: JSON.parse(readFileSync(file, "utf8")), scans: state.scans,
      locked: existsSync(join(tree.root, "spec-board/workspace.lock")) };
    return control(request, signal);
  };
  const result = unwrap(await controlReservedWorker(ctx, owned, port, "archive"));
  expect(result).toMatchObject({ kind: "closed", capacity: "release" });
  expect(calls).toEqual([{ action: "archive", id: expect.any(String), handle: owned.handle }]);
  expect(during).toEqual({ scans: 2, locked: true, snapshot: { schemaVersion: 1, workers: [
    { state: "archive-pending", pending: { action: "archive", id: calls[0]!.id }, handle: owned.handle },
  ] } });
  expect(state.scans).toBe(4);
  expect(existsSync(file)).toBeFalse();
});

test("a user continuation between reservation and dispatch permanently fences control", async () => {
  const { port, calls, state } = fixture(owned, "inProgress");
  const observe = port.observe;
  port.observe = async (...args) => {
    if (state.scans) state.resumed = true;
    return observe(...args);
  };
  expect(unwrap(await controlReservedWorker(ctx, owned, port, "interrupt"))).toMatchObject({
    capacity: "hold", kind: "attention", worker: { state: "superseded" },
  });
  state.resumed = false;
  const superseded = await saved();
  unwrap(await controlReservedWorker(ctx, superseded, port, "interrupt"));
  expect(state.scans).toBe(2);
  expect(calls).toBeEmpty();
});

test("two controllers can issue only one interruption and acknowledgement alone never frees the slot", async () => {
  const { port, calls } = fixture(owned, "inProgress");
  const results = await Promise.all([1, 2].map(() => controlReservedWorker(ctx, owned, port, "interrupt")));
  expect(results.filter(result => result.ok)).toEqual([expect.objectContaining({
    value: expect.objectContaining({ capacity: "hold", kind: "wait" }),
  })]);
  expect(calls).toEqual([{ handle: owned.handle, id: expect.any(String), action: "interrupt" }]);
  expect(await saved()).toMatchObject({ state: "stopping", pending: { id: calls[0]!.id, action: "interrupt" } });
});

test("restart after lost archive reply requires independent exact acknowledgement and fresh close-out", async () => {
  const { port, calls, state } = fixture(owned);
  port.control = async request => {
    calls.push(request);
    throw Error("disconnected");
  };
  expect(unwrap(await controlReservedWorker(ctx, owned, port, "archive"))).toMatchObject({
    capacity: "hold", kind: "attention", worker: { state: "control-outcome-unknown" },
  });
  const pending = await saved();
  expect((await controlReservedWorker(ctx, owned, port, "archive")).ok).toBeFalse();
  unwrap(await controlReservedWorker(ctx, pending, port, "archive"));
  expect(calls).toHaveLength(1);
  const ack = { ...calls[0]!, outcome: "acknowledged" } as const;
  for (const wrong of [
    { ...ack, id: "other" }, { ...ack, action: "interrupt" }, { ...ack, outcome: "failed" },
    { ...ack, handle: { ...ack.handle, turn: "later" } },
    { ...ack, handle: { ...ack.handle, reservation: { ...ack.handle.reservation, generation: "later" } } },
  ] as const) {
    expect(unwrap(await inspectReservedWorker(ctx, pending, port, wrong)).capacity).toBe("hold");
  }
  state.children = true;
  expect(unwrap(await inspectReservedWorker(ctx, pending, port, ack)).capacity).toBe("hold");
  state.children = false;
  expect(unwrap(await inspectReservedWorker(ctx, pending, port, ack)).capacity).toBe("release");
  expect(calls).toHaveLength(1);
});

test("cancelled dispatch holds capacity even if the reply arrives late", async () => {
  const { port, calls } = fixture(owned);
  const cancel = new AbortController();
  const late = Promise.withResolvers<Awaited<ReturnType<WorkerControlPort["control"]>>>();
  port.control = async request => {
    calls.push(request);
    cancel.abort();
    return late.promise;
  };
  const result = unwrap(await controlReservedWorker(ctx, owned, port, "archive", cancel.signal));
  expect(result).toMatchObject({ capacity: "hold", worker: { state: "control-outcome-unknown" } });
  late.resolve(ok({ ...calls[0]!, outcome: "acknowledged" }));
  unwrap(await controlReservedWorker(ctx, await saved(), port, "archive"));
  expect(calls).toHaveLength(1);
  expect(await saved()).toMatchObject({ state: "control-outcome-unknown" });
});

test("unexpected control receipts cannot close or automatically retry", async () => {
  const { port, calls } = fixture(owned);
  port.control = async request => {
    calls.push(request);
    return ok({ ...request, id: "another", outcome: "acknowledged" });
  };
  expect(unwrap(await controlReservedWorker(ctx, owned, port, "archive"))).toMatchObject({
    capacity: "hold", worker: { state: "control-outcome-unknown" },
  });
  const pending = await saved();
  expect(pending).toEqual({ state: "control-outcome-unknown", handle: owned.handle,
    pending: { action: "archive", id: calls[0]!.id } });
  const observe = port.observe;
  port.observe = async (...args) => ok({ ...unwrap(await observe(...args)),
    control: { ...calls[0]!, outcome: "acknowledged" } });
  expect(unwrap(await controlReservedWorker(ctx, pending, port, "archive")).capacity).toBe("hold");
  expect(calls).toHaveLength(1);
});

test("a continuation during archive invalidates even the exact reply", async () => {
  const { port, state, calls } = fixture(owned);
  const control = port.control;
  port.control = async (...args) => {
    state.resumed = true;
    return control(...args);
  };
  expect(unwrap(await controlReservedWorker(ctx, owned, port, "archive"))).toMatchObject({
    capacity: "hold", worker: { state: "superseded" },
  });
  expect(await saved()).toMatchObject({ state: "superseded", handle: owned.handle });
  expect(calls).toEqual([{ action: "archive", id: expect.any(String), handle: owned.handle }]);
});

test("the saved launch, run generation, source and owned turn must match before any native read", async () => {
  const { port, state, calls } = fixture(owned);
  const { handle } = owned;
  for (const patch of [
    { turn: "next" }, { session: { ...handle.session, source: { runtime: "codex", key: "other" } } },
    { reservation: { ...handle.reservation, generation: "run-2" } },
    { reservation: { ...handle.reservation, launchKey: "retry" } },
  ] as const) {
    const stale = { state: "owned", handle: { ...handle, ...patch } } as const;
    expect((await controlReservedWorker(ctx, stale, port, "archive")).ok).toBeFalse();
  }
  port.handle.turn = "later";
  expect(unwrap(await controlReservedWorker(ctx, owned, port, "archive")).kind).toBe("attention");
  expect(state.scans).toBe(0);
  expect(calls).toBeEmpty();
  expect(await saved()).toEqual(owned);
});

test("generation change after persisting the intent blocks dispatch, even across restarts", async () => {
  const { port, calls } = fixture(owned);
  const changing = { ...ctx, refresh: async () =>
    ok(readFileSync(file, "utf8").includes("archive-pending") ? { ...run, generation: "next" } : run) };
  expect((await controlReservedWorker(changing, owned, port, "archive")).ok).toBeFalse();
  const pending = await saved();
  expect(pending.state).toBe("archive-pending");
  unwrap(await controlReservedWorker(ctx, pending, port, "archive"));
  expect(calls).toBeEmpty();
});

test.each([2, 3])("a run replaced during scan %i cannot authorize dispatch or release", async scan => {
  const { port, state, calls } = fixture(owned);
  const changing = { ...ctx, refresh: async () => ok(state.scans < scan ? run : { ...run, generation: "next" }) };
  const result = await controlReservedWorker(changing, owned, port, "archive");
  expect(calls).toHaveLength(scan === 2 ? 0 : 1);
  expect(result.ok).toBeFalse();
  expect(await saved()).toMatchObject({ state: "archive-pending", pending: { action: "archive" } });
});

test.each(["dirty", "children", "approval"] as const)("a late %s change prevents dispatch", async field => {
  const { port, calls, state } = fixture(owned, field === "approval" ? "inProgress" : "completed");
  const observe = port.observe;
  port.observe = async (...args) => {
    if (state.scans) state[field] = true;
    return observe(...args);
  };
  expect(unwrap(await controlReservedWorker(ctx, owned, port, field === "approval" ? "interrupt" : "archive")).capacity).toBe("hold");
  expect(calls).toBeEmpty();
});

test.each(["lock", "reservation"])("a replaced %s during the final scan blocks control and survives", async field => {
  const { port, calls, state } = fixture(owned);
  const path = field === "lock" ? join(tree.root, "spec-board/workspace.lock") : file;
  const observe = port.observe;
  port.observe = async (...args) => {
    const result = await observe(...args);
    if (state.scans === 2) writeFileSync(path, "replacement");
    return result;
  };
  expect((await controlReservedWorker(ctx, owned, port, "archive")).ok).toBeFalse();
  expect(calls).toBeEmpty();
  expect(readFileSync(path, "utf8")).toBe("replacement");
});

test("a failed archive witness keeps the exact pending row after acknowledgement", async () => {
  const { port, calls } = fixture(owned);
  const witnesses: string[] = [];
  ctx.beforeRemoval = row => {
    if (row.state === "archive-pending") witnesses.push(row.pending.id);
    return false;
  };
  expect((await controlReservedWorker(ctx, owned, port, "archive")).ok).toBeFalse();
  expect(calls).toHaveLength(1);
  expect(witnesses).toEqual([calls[0]!.id]);
  expect(await saved()).toEqual({ state: "archive-pending", handle: owned.handle,
    pending: { action: "archive", id: calls[0]!.id } });
});
