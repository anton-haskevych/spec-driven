import { delegationFixture } from "./worker-delegation-fixture";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { stateDirIn } from "../core/git";
import type { WorkerHandle } from "../crew/worker-ownership";
import { capacityDigest, workerAuthority } from "../crew/worker-authority";
import { launchTitle } from "../launch/title";
import { reconnectCodexWorker, type WorkerDispatch } from "./support/runtime/codex/worker-reconnect";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-recovery-"); });
afterEach(() => tree.cleanup());

function controller() {
  const f = worldFixture(tree);
  const { expected } = f.input;
  const scope = { machine: expected.owner.machine, repositories: [expected.repository],
    configured: f.sample.installations.map(i => i.source) };
  expected.capacityScope = scope;
  expected.generation = f.ctx.generation = "a".repeat(64) + "." + capacityDigest(scope);
  f.sample.current = structuredClone(expected);
  f.ctx.refresh = workerAuthority(expected, f.deps.read);
  return f;
}

async function loseReply(stopBeforeSend = false) {
  const first = controller();
  const { codex } = first.deps;
  let qualification: WorkerDispatch["qualification"] | undefined;
  const dispatches: WorkerDispatch[] = [];
  const support = delegationFixture(codex.source);
  codex.delegation = support.delegation;
  codex.prepareDispatch = intent => {
    qualification = structuredClone(intent);
    if (stopBeforeSend) support.state = "contradicted";
  };
  const send = codex.request;
  codex.request = async (request, signal) => {
    const reply = await send(request, signal);
    if (request.method !== "turn/start") return reply;
    if (!qualification) throw Error("unqualified send");
    dispatches.push(structuredClone({ qualification, request }));
    throw Error("lost acknowledgement");
  };
  const [attempt] = unwrap(await first.tick());
  if (attempt?.state !== "unconfirmed" || !qualification) throw Error("expected qualified partial session");
  const { reservation } = attempt;
  const partial = { state: "outcome-unknown", reservation, session: first.session } as const;
  const next = controller();
  expect(await next.stored()).toEqual([partial]);
  expect(first.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
  expect(first.calls.filter(c => c.method === "turn/start")).toHaveLength(stopBeforeSend ? 0 : 1);
  return recordedHistory(next, partial, dispatches, structuredClone(qualification.binding.input));
}

function recordedHistory(next: ReturnType<typeof controller>, partial: Omit<WorkerHandle, "turn">,
  dispatches: WorkerDispatch[], content: WorkerDispatch["request"]["input"]) {
  const { reservation, session } = partial;
  const turn = "native-lost-reply";
  const handle = { reservation, session, turn };
  const native = reconnectFixture(next);
  const { ports, calls, state } = native;
  state.loaded = true;
  next.ack.id = turn;
  const input = { turnId: turn, item: { type: "userMessage", id: "original", content } };
  const name = launchTitle(reservation.target.spec, "execute", reservation.target.id);
  const request = ports.request;
  const evidence = ports.evidence;
  const factories: WorkerHandle[] = [];
  ports.evidence = h => { factories.push(h); return evidence(h); };
  ports.dispatches = dispatches;
  ports.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (call.method === "thread/read") return { ok: true, value: { thread: { ...native.thread(), name } } };
    if (call.method === "thread/items/list") return { ok: true, value: { data: [input], nextCursor: null } };
    return reply;
  };
  const reconnect = () => reconnectCodexWorker(next.input, reservation, ports);
  const bytes = () => readFileSync(stateDirIn(reservation.repository, "crew", "reservations.json"));
  return { next, calls, state, ports, input, factories, dispatches, handle, reconnect, bytes };
}

test("one qualified send with a lost reply recovers only its original turn after restart", async () => {
  const f = await loseReply();
  const worker = { state: "owned", handle: f.handle } as const;
  const wait = { kind: "wait", capacity: "hold", worker } as const;
  expect(await f.reconnect()).toEqual({ ok: true, value: wait });
  expect(await f.next.stored()).toEqual([worker]);
  expect(f.factories).toEqual([f.handle]);
  expect(unwrap(await f.reconnect())).toEqual(wait);
  expect(unwrap(await f.next.tick())).toBeEmpty();
  expect(f.next.calls).toBeEmpty();
  expect(f.calls.every(r => r.threadId === f.handle.session.id)).toBeTrue();
  expect(f.calls.some(r => r.method === "thread/items/list" && r.turnId === f.handle.turn)).toBeTrue();
});

test("qualification followed by a failed final recheck grants no reads, even with matching history", async () => {
  const f = await loseReply(true);
  const before = f.bytes();
  expect((await f.reconnect()).ok).toBeFalse();
  expect(f.bytes()).toEqual(before);
  expect(f.calls).toBeEmpty();
  expect(f.factories).toBeEmpty();
});

test.each(["duplicate", "generation", "session", "input", "delegation", "skill", "coverage"])(
  "reject %s drift before searching a partial session", async fault => {
    const f = await loseReply();
    const before = f.bytes();
    const send = f.dispatches[0]!;
    const { binding } = send.qualification;
    if (fault === "duplicate") f.dispatches.push(structuredClone(send));
    if (fault === "generation") binding.reservation.generation = "old";
    if (fault === "session") send.request.threadId = "foreign";
    if (fault === "input") send.request.input[0].text += " changed";
    if (fault === "delegation" && "proof" in send.qualification) send.qualification.proof = "";
    if (fault === "skill") f.next.sample.installations.find(i => i.source.runtime === "codex")!.skill += "/other";
    if (fault === "coverage") f.next.sample.coverage = "incomplete";
    expect((await f.reconnect()).ok).toBeFalse();
    expect(f.bytes()).toEqual(before);
    expect(f.calls).toBeEmpty();
    expect(f.factories).toBeEmpty();
  });

test.each(["later", "copied", "missing", "second", "cursor", "drift", "cancel", "release", "duplicate", "changed dispatch"])(
  "partial recovery holds on %s evidence without invoking completion", async fault => {
    const f = await loseReply();
    const before = f.bytes();
    const read = f.ports.request;
    const stop = new AbortController();
    f.ports.cancel = stop.signal;
    f.ports.request = async (call, signal) => {
      const result = await read(call, signal);
      if (call.method !== "thread/items/list") return result;
      if (fault === "later") f.state.later = true;
      if (fault === "copied") f.input.item.content[0].text += " forwarded";
      if (fault === "drift") f.ports.source.key = "foreign";
      if (fault === "cancel") stop.abort();
      if (fault === "changed dispatch") f.dispatches.length = 0;
      if (fault === "release") f.next.sample.installations = [];
      const data = fault === "missing" ? [] : [f.input];
      if (fault === "duplicate") data.push(f.input);
      if (fault === "second" && call.cursor) data[0] = { ...f.input, item: { ...f.input.item, id: "second" } };
      const nextCursor = fault === "cursor" || (fault === "second" && !call.cursor) ? "more" : null;
      return { ok: true, value: { data, nextCursor } };
    };
    expect((await f.reconnect()).ok).toBeFalse();
    expect(f.bytes()).toEqual(before);
    expect(f.factories).toBeEmpty();
  });

test.each(["waitingOnApproval", "waitingOnUserInput"])("recover paginated running input and route %s by exact handle", async flag => {
  const f = await loseReply();
  f.state.flags = [flag];
  const read = f.ports.request;
  f.ports.request = async (call, signal) => {
    const reply = await read(call, signal);
    if (call.method !== "thread/items/list" || call.cursor) return reply;
    const item = { type: "reasoning", id: "work" };
    return { ok: true, value: { data: [{ item, turnId: call.turnId }], nextCursor: "first" } };
  };
  const reason = flag === "waitingOnApproval" ? "approval" : "input";
  const worker = { state: "owned", handle: f.handle } as const;
  expect(unwrap(await f.reconnect())).toEqual({ kind: "attention", capacity: "hold", reason, worker });
  expect(await f.next.stored()).toEqual([worker]);
  expect(f.calls.some(r => r.method === "thread/items/list" && r.cursor === "first")).toBeTrue();
  expect(f.calls.every(r => r.method === "thread/read" || r.method.endsWith("/list"))).toBeTrue();
});

test("a competing recovery wins once and the stale reader cannot replace the adopted row", async () => {
  const f = await loseReply();
  const read = f.ports.request;
  let other = false;
  f.ports.request = async (call, signal) => {
    if (!other) {
      other = true;
      expect(unwrap(await f.reconnect())).toMatchObject({ kind: "wait", worker: { handle: f.handle } });
    }
    return read(call, signal);
  };
  expect((await f.reconnect()).ok).toBeFalse();
  expect(await f.next.stored()).toEqual([{ state: "owned", handle: f.handle }]);
  expect(f.factories).toEqual([f.handle]);
});

test("a same-time continuation during authority refresh never receives the original approval route", async () => {
  const f = await loseReply();
  const read = f.ports.read;
  f.state.flags = ["waitingOnApproval"];
  f.ports.read = async (...args) => {
    if (f.calls.some(call => call.method === "thread/items/list")) f.state.later = true;
    return read(...args);
  };
  const result = await f.reconnect();
  if (result.ok) expect(result.value).toMatchObject({ capacity: "hold", kind: "attention", reason: "unowned continuation" });
  expect(await f.next.stored()).toMatchObject([{ state: "superseded", handle: f.handle }]);
});

test.each(["unloaded", "cancelled", "uncertain", "malformed", "missing coverage"])(
  "%s partial evidence preserves the slot without a resume or retry", async fault => {
    const f = await loseReply();
    const before = f.bytes();
    const request = f.ports.request;
    if (fault === "missing coverage") f.next.sample.inputs.snapshot.coverage = [];
    if (fault === "unloaded") f.state.loaded = false;
    const stop = new AbortController();
    f.ports.cancel = stop.signal;
    f.ports.request = async (call, signal) => {
      if (fault === "cancelled") {
        stop.abort();
        return new Promise<never>(() => {});
      }
      if (!f.calls.length && fault === "malformed") {
        f.calls.push(call);
        return { ok: true, value: { data: [{ id: f.handle.turn }], nextCursor: null } };
      }
      if (fault === "uncertain") f.state.later = true;
      return request(call, signal);
    };
    expect((await f.reconnect()).ok).toBeFalse();
    expect(f.bytes()).toEqual(before);
    expect(f.calls.some(r => r.method === "thread/resume")).toBeFalse();
    expect(f.factories).toBeEmpty();
  });

test.each(["key", "receipt", "incomplete"])("matching copies of an invalid %s cannot establish a send", async fault => {
  const f = await loseReply();
  const record = f.dispatches[0]!;
  const message = record.request.input[0];
  if (fault === "key") message.text = message.text.replace(f.handle.reservation.launchKey, "another");
  if (fault === "receipt") message.text = message.text.replace(/^.*\n/, "Private delivery check.\n");
  if (fault === "incomplete") message.text = message.text.split("\n").slice(0, 2).join("\n");
  record.qualification.binding.input = structuredClone(record.request.input);
  f.input.item.content = structuredClone(record.request.input);
  const before = f.bytes();
  expect((await f.reconnect()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect(f.bytes()).toEqual(before);
});
