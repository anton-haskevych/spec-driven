import { afterEach, beforeEach, expect, test } from "bun:test";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { observeReservedWorker } from "./support/crew/simulated-reservations";
import { reservationDocument } from "../crew/reservations-document";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-lifecycle-"); });
afterEach(() => tree.cleanup());

test("one confirmed start verifies its task, rejoins after unload and reports attention without answering", async () => {
  const f = lifecycleFixture(tree);
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  const handle = await f.owned();
  expect(f.calls.map(c => c.method)).toEqual([
    "thread/start", "thread/read", "thread/turns/list", "thread/name/set", "thread/read", "thread/turns/list",
    "turn/start", "thread/items/list", "thread/read", "thread/turns/list",
  ]);
  const task = f.calls.find(c => c.method === "turn/start");
  expect(task?.input[0].text).toContain(handle.reservation.launchKey);
  expect(task?.input[1].path).toBe(f.controller.installation.skill);
  expect(handle).toMatchObject({ session: { source: f.ports.codex.source, id: f.session.id }, turn: f.ack.id });
  for (const [flag, reason] of [["waitingOnApproval", "approval"], ["waitingOnUserInput", "input"]] as const) {
    f.native.state.flags = [flag];
    expect(unwrap(await f.reconnect(handle))).toMatchObject({ capacity: "hold", kind: "attention", reason });
  }
  expect(f.native.proofs).toBeEmpty();
  expect(f.native.calls.every(c => c.threadId === handle.session.id)).toBeTrue();
  expect(f.native.calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(await f.stored()).toEqual([{ state: "owned", handle }]);
});

test("a restart rejects a second controller, stale selection or different turn before native access", async () => {
  const handle = await lifecycleFixture(tree).owned();
  const f = lifecycleFixture(tree);
  f.state.controllers.push({ ...f.sample.current, generation: "other" });
  expect((await f.reconnect(handle)).ok).toBeFalse();
  f.state.controllers.pop();
  f.state.active = false;
  expect((await f.reconnect(handle)).ok).toBeFalse();
  f.state.active = true;
  f.sample.state = f.sample.run.state = "finished";
  expect((await f.reconnect(handle)).ok).toBeFalse();
  f.sample.state = f.sample.run.state = "running";
  expect((await f.reconnect({ ...handle, turn: "another" })).ok).toBeFalse();
  expect((await f.reconnect({ ...handle, session: { ...handle.session, id: "another" } })).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
  expect(f.calls).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "owned", handle }]);
});

test("a replaced turn between start and scheduler readback cannot be adopted under the same reservation", async () => {
  const f = lifecycleFixture(tree);
  await f.ask();
  const read = f.ports.read;
  const { repository } = f.input.expected;
  const file = stateDirIn(repository, "crew", "reservations.json");
  f.ports.read = async (...args) => {
    const rows = reservationDocument(readIfPresent(file) ?? "", repository);
    const worker = rows?.[0];
    if (worker?.state === "owned" && worker.handle.turn === f.ack.id) {
      worker.handle.turn = "replacement";
      tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: rows }));
    }
    return read(...args);
  };
  expect((await f.start()).ok).toBeFalse();
  expect(await f.stored()).toMatchObject([{ state: "owned", handle: { turn: "replacement" } }]);
  expect(f.native.calls).toBeEmpty();
});

test("lost turn acknowledgement never adopts the apparent latest turn or retries", async () => {
  const f = lifecycleFixture(tree);
  await f.ask();
  const send = f.ports.codex.request;
  f.ports.codex.request = async (call, signal) => {
    const reply = await send(call, signal);
    if (call.method === "turn/start") throw Error("lost");
    return reply;
  };
  expect((await f.start()).ok).toBeFalse();
  const [partial] = await f.stored();
  if (partial?.state !== "outcome-unknown" || !partial.session) throw Error("expected partial launch");
  expect((await f.reconnect({ reservation: partial.reservation, session: partial.session, turn: f.ack.id })).ok).toBeFalse();
  expect((await f.start()).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
  expect(f.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
  expect(await f.stored()).toEqual([partial]);
});

test("process, terminal and publication checks precede close-out and an exact pending receipt", async () => {
  const f = lifecycleFixture(tree);
  const handle = await f.owned();
  const { state, ports, proofs } = f.native;
  state.status = "completed";
  const request = ports.request;
  ports.request = async (call, signal) => call.method === "thread/backgroundTerminals/list"
    ? { ok: true, value: { data: [{ processId: "yielded" }], nextCursor: null } } : request(call, signal);
  const blocked = { capacity: "hold", kind: "attention", reason: "process cleanup unverified" };
  expect(unwrap(await f.reconnect(handle))).toMatchObject(blocked);
  ports.request = request;
  state.child = true;
  expect(unwrap(await f.reconnect(handle))).toMatchObject(blocked);
  expect(proofs).toEqual([handle, handle]);
  state.child = false;
  const evidence = ports.evidence;
  ports.evidence = saved => ({ ...evidence(saved), processes: async () => ({
    ok: true, value: { handle: saved, foreground: "present", descendants: "clear" },
  }) });
  expect(unwrap(await f.reconnect(handle))).toMatchObject(blocked);
  ports.evidence = saved => ({ ...evidence(saved), processes: async () => ({
    ok: true, value: { handle: { ...saved, turn: "foreign" }, foreground: "clear", descendants: "clear" },
  }) });
  expect(unwrap(await f.reconnect(handle))).toMatchObject(blocked);
  ports.evidence = evidence;
  state.pushed = false;
  expect(unwrap(await f.reconnect(handle))).toMatchObject({ capacity: "hold", verdict: { kind: "missing" } });
  state.pushed = true;
  const clean = unwrap(await f.reconnect(handle));
  if (clean.kind !== "close-out" || clean.verdict.kind !== "ok") throw Error("missing close-out");
  expect(clean.capacity).toBe("hold");
  expect(await f.stored()).toEqual([clean.worker]);

  const pending = unwrap(await observeReservedWorker(f.ctx, clean.worker, {
    handle, activity: "completed", newestTurn: handle.turn,
    children: { foreground: "clear", yielded: "clear", descendants: "clear" },
    completion: { handle, text: clean.verdict.report, facts: {
      kind: "execute", tree: handle.reservation.cwd, dirty: false, handedOff: true, pushed: true, claimLive: false,
    } },
  }, { action: "archive", id: "archive-id" }));
  if (pending.kind !== "control") throw Error("missing archive intent");
  const receipt = { ...pending.request, outcome: "acknowledged" } as const;
  state.claimLive = true;
  expect(unwrap(await f.reconnect(handle, receipt)).capacity).toBe("hold");
  state.claimLive = false;
  expect(unwrap(await f.reconnect(handle, receipt))).toMatchObject({ kind: "closed", capacity: "release" });
  expect(await f.stored()).toBeEmpty();
});
