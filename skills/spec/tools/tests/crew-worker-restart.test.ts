import { verifyReadmission } from "./crew-preparation";
import { releasesUnsentLaunches } from "./crew-unsent";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { observeRestartedWorker } from "./support/runtime/codex/worker-restart";
import { writerInstance } from "../runtime/codex/writer-instance";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-restart-"); });
afterEach(() => tree.cleanup());

function freshController() {
  const common = realpathSync(tree.root);
  return workerPassFixture(tree, { projectDir: "/work", common, runner: gitStub({ commonDir: common }) });
}

async function restart(question: string) {
  const f = freshController();
  f.state.question = question;
  f.request.action = "confirm-resume";
  f.controller.selectionId = "answer";
  f.native.state.loaded = true;
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("missing worker");
  const snapshot = f.sample.inputs.snapshot;
  const live = runtimeSession(structuredClone(worker.handle.session), { cwd: f.choice.assignment.path, status: "busy" });
  snapshot.sessions = [...snapshot.sessions, live];
  const observe = () => observeRestartedWorker(f.request, f.authority, {
    controller: f.controller, world: f.world, runner: f.input.runner, observe: f.native.ports.request,
  });
  const dir = stateDirIn(f.controller.common);
  const marker = readdirSync(dir).find(file => /^crew-confirm-.*\.json$/.test(file));
  if (!marker) throw Error("missing confirmation");
  return { ...f, observe, live, worker, snapshot, marker: join(dir, marker), file: join(dir, "crew/reservations.json") };
}

async function confirmed() {
  const initial = workerPassFixture(tree);
  await initial.approve();
  const result = await initial.pass();
  if (!result.ok || result.value.kind !== "wait") throw Error("missing running worker");
  return restart(initial.state.question);
}

test.each(["thread/start", "turn/start", "thread/items/list"] as const)(
  "a missed %s reply holds the same reservation across subsequent passes", async method => {
    const initial = workerPassFixture(tree);
    initial.controller.delivery = "private";
    await initial.approve();
    const send = initial.ports.codex.request;
    initial.ports.codex.request = async (call, signal) => {
      const response = await send(call, signal);
      if (call.method === method) throw Error("reply lost");
      return response;
    };
    expect(await initial.pass()).toMatchObject({ ok: false, capacity: "hold" });
    const saved = await initial.stored();
    expect(saved).toMatchObject([{ state: "outcome-unknown", reservation: { slot: 1 } }]);
    const calls = initial.calls.length;
    expect(await initial.pass()).toMatchObject({ ok: false, capacity: "hold" });
    expect(initial.calls).toHaveLength(calls);
    expect(initial.calls.filter(call => call.method === method)).toHaveLength(1);
    const dir = stateDirIn(initial.controller.common);
    const files = readdirSync(dir);
    for (const turn of ["later", "again"]) {
      const next = freshController();
      next.controller.delivery = "private";
      next.controller.originalTurn = next.controller.selectionId = turn;
      expect(await next.pass()).toEqual({ ok: true, value: {
        kind: "reconcile", capacity: "hold", attempts: [], remaining: saved,
      } });
      expect(next.calls).toBeEmpty();
      expect(next.native.calls).toBeEmpty();
      expect(await next.stored()).toEqual(saved);
      expect(readdirSync(dir)).toEqual(files);
    }
  });

test("a private delivery slot is discoverable without granting control or reconstructing a missing receipt", async () => {
  const initial = workerPassFixture(tree);
  initial.controller.delivery = "private";
  await initial.approve();
  expect(await initial.pass()).toMatchObject({ ok: true, value: { kind: "wait", capacity: "hold" } });
  const f = await restart(initial.state.question);
  f.controller.delivery = "private";
  unlinkSync(f.marker + ".worker");
  const next = freshController();
  next.controller.delivery = "private";
  next.controller.originalTurn = next.controller.selectionId = "later";
  expect(await next.pass()).toEqual({ ok: true, value: {
    kind: "reconcile", capacity: "hold", attempts: [], remaining: [f.worker],
  } });
  expect(await f.observe()).toMatchObject({ ok: false, capacity: "hold" });
  expect(readIfPresent(f.marker + ".worker")).toBeUndefined();
  expect(next.calls).toBeEmpty();
  expect(next.native.calls).toBeEmpty();
  expect(await next.stored()).toEqual([f.worker]);
  writeFileSync(f.file, JSON.stringify({ schemaVersion: 1, workers: [{ ...f.worker, state: "superseded" }] }));
  expect(await next.pass()).toMatchObject({ ok: false, capacity: "hold" });
});

test("ambiguous run, target or reservation evidence holds without returning a matching worker", async () => {
  const f = await confirmed();
  const next = freshController();
  next.controller.delivery = "private";
  const blocked = async () => {
    const before = readIfPresent(f.file);
    expect(await next.pass()).toMatchObject({ ok: false, capacity: "hold" });
    expect(next.calls).toBeEmpty();
    expect(next.native.calls).toBeEmpty();
    expect(readIfPresent(f.file)).toBe(before);
  };
  next.state.controllers.push(structuredClone(next.sample.current));
  await blocked();
  next.state.controllers.pop();
  next.choice.target.id = "2";
  await blocked();
  next.choice.target.id = "1";
  next.registry.tip = "a".repeat(40);
  await blocked();
  next.registry.tip = f.registry.tip;
  const r = f.worker.handle.reservation;
  for (const change of [{ generation: "later" }, { machine: "remote" }, { cwd: "/different" }, { user: "other" },
    { revision: "sha256:" + "b".repeat(64) }, { source: otherCodexSource }]) {
    const partial = { state: "outcome-unknown", reservation: { ...r, ...change } };
    writeFileSync(f.file, JSON.stringify({ schemaVersion: 1, workers: [partial] }));
    await blocked();
  }
  writeFileSync(f.file, JSON.stringify({ schemaVersion: 1, workers: [f.worker, f.worker] }));
  await blocked();
  writeFileSync(f.file, "{");
  await blocked();
});

test("a fresh controller process can observe the original worker without the launch closure", async () => {
  tree.write("spec-board/crew/run-alpha.md", runText);
  const first = Bun.spawnSync([process.execPath, join(import.meta.dir, "crew-worker-restart-process.ts"), tree.root]);
  expect(first.stderr.toString()).toBe("");
  expect(first.exitCode).toBe(0);
  await verifyReadmission(tree.root);
  await releasesUnsentLaunches(join(tree.root, "unsent"));
  const f = await restart(first.stdout.toString());
  const original = readIfPresent(f.marker);
  expect((await f.pass()).ok).toBeFalse();
  for (const [flag, reason] of [["waitingOnApproval", "approval"], ["waitingOnUserInput", "input"]] as const) {
    f.native.state.flags = [flag];
    const result = await f.observe();
    expect(result).toMatchObject({ ok: true, value: { kind: "attention", reason, capacity: "hold", worker: f.worker } });
    expect(result).not.toHaveProperty("follow");
    expect(f.native.calls.splice(0).map(c => c.method)).toEqual(["thread/read", "thread/turns/list", "thread/read", "thread/turns/list"]);
  }
  f.native.state.flags = [];
  f.native.state.status = "completed";
  f.live.status = "idle";
  const completed = await f.observe();
  expect(completed).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" },
    turn: { activity: "completed", report: "Crew: needs you 0 · next nothing", handle: f.worker.handle } });
  expect(completed).not.toHaveProperty("recovered");
  expect(f.calls).toBeEmpty();
  expect(readIfPresent(f.marker)).toBe(original);
  expect(await f.stored()).toEqual([f.worker]);
});

test("a changed start tip blocks access and a legacy receipt permits only the original observation", async () => {
  const f = await confirmed();
  const file = f.marker + ".worker";
  writeFileSync(file, readIfPresent(file)!.replace(f.registry.tip, "b".repeat(40)));
  expect(await f.observe()).toMatchObject({ ok: false, capacity: "hold" });
  expect(f.native.calls).toBeEmpty();
  const marker = { file: f.marker, text: readIfPresent(f.marker) };
  const pin = [marker, writerInstance(f.marker), f.controller.peerBinding, f.controller.executionPath,
    f.worker.handle, writerInstance(f.file)];
  const binding = Bun.CryptoHasher.hash("sha256", JSON.stringify(pin), "hex");
  writeFileSync(file, JSON.stringify({ schema: 1, binding }));
  expect(await f.observe()).toMatchObject({ value: { kind: "wait", capacity: "hold", worker: f.worker } });
});

test("a later turn on the final read discards the completed report", async () => {
  const f = await confirmed();
  f.native.state.status = "completed";
  f.live.status = "idle";
  const read = f.native.ports.request;
  f.native.ports.request = async (call, signal) => {
    const reply = await read(call, signal);
    if (call.method === "thread/items/list") f.native.state.later = true;
    return reply;
  };
  const result = await f.observe();
  expect(result).toMatchObject({ value: { capacity: "hold", reason: "unowned continuation" } });
  expect(result).not.toHaveProperty("recovered");
  expect(result).toHaveProperty("turn", undefined);
  expect(await f.stored()).toEqual([{ state: "superseded", handle: f.worker.handle }]);
});

type Fixture = Awaited<ReturnType<typeof confirmed>>;
const changes: Record<string, (f: Fixture) => void> = {
  inactive: f => { f.state.active = false; },
  generation: f => { f.state.controllers[0]!.generation = "later"; },
  machine: f => { f.state.controllers[0]!.owner.machine = f.controller.owner.machine = "other"; },
  source: f => { f.live.ref.source = otherCodexSource; },
  daemon: f => { f.controller.peerBinding = "replacement"; },
  request: f => { f.state.request += " hold"; },
  reply: f => { f.controller.selectionId = "later"; },
  question: f => { f.state.question += " changed"; },
  answer: f => { f.state.answer = "Yes, resume in auto"; },
  approval: f => { unlinkSync(f.marker); },
  receipt: f => { unlinkSync(f.marker + ".worker"); },
  registry: f => { f.registry.identity = "another-checkout"; },
  tip: f => { f.registry.tip = "a".repeat(40); },
  board: f => { f.sample.inputs.plans = { ...f.sample.inputs.plans, pending: 1 }; },
  checkout: f => { f.sample.checkouts[0]!.clean = false; },
  moved: f => { f.live.cwd += "-moved"; },
  coverage: f => { f.snapshot.coverage = f.snapshot.coverage.filter(c => c.source.runtime === "codex"); },
  missing: f => { f.snapshot.sessions = f.snapshot.sessions.slice(0, 1); },
};
for (const [name, change] of Object.entries(changes)) {
  test("restart refuses changed " + name + " before worker access", async () => {
    const f = await confirmed();
    change(f);
    expect((await f.observe()).ok).toBeFalse();
    expect(f.native.calls).toBeEmpty();
    expect(f.calls).toBeEmpty();
    expect(await f.stored()).toEqual([f.worker]);
  });
}

test.each(["turn", "session", "partial", "interrupt", "archive", "rollback"])("restart fences %s reservation evidence", async drift => {
  const f = await confirmed();
  const { handle } = f.worker;
  if (drift === "turn") handle.turn = f.ack.id = "later";
  if (drift === "session") handle.session.id = f.live.ref.id = f.session.id = "other";
  const worker = drift === "partial" ? { state: "outcome-unknown", reservation: handle.reservation, session: handle.session }
    : drift === "interrupt" || drift === "archive" ? {
      state: drift === "interrupt" ? "stopping" : "archive-pending", handle, pending: { action: drift, id: "pending" },
    } : f.worker;
  const text = JSON.stringify({ schemaVersion: 1, workers: [worker] });
  unlinkSync(f.file);
  tree.write("spec-board/crew/reservations.json", text);
  expect((await f.observe()).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
  expect(readIfPresent(f.file)).toBe(text);
});

test("a new turn supersedes the worker permanently, even if the native view rolls back", async () => {
  const f = await confirmed();
  f.native.state.later = true;
  expect(await f.observe()).toMatchObject({ value: { capacity: "hold", reason: "unowned continuation",
    worker: { state: "superseded", handle: f.worker.handle } } });
  f.native.state.later = false;
  f.native.calls.length = 0;
  expect((await f.observe()).ok).toBeFalse();
  expect(f.native.calls).toBeEmpty();
});

test("an unloaded or settled worker cannot recover control or release capacity", async () => {
  const f = await confirmed();
  f.native.state.loaded = false;
  expect(await f.observe()).toMatchObject({ value: { capacity: "hold", reason: "ownership unverified" } });
  expect(f.native.calls.map(c => c.method)).toEqual(["thread/read"]);
  f.native.state.loaded = true;
  f.native.state.status = "completed";
  f.live.status = "idle";
  expect(await f.observe()).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" },
    turn: { activity: "completed", handle: f.worker.handle } });
  expect(await f.stored()).toEqual([f.worker]);
});

test("lost approval during observation suppresses the result and retains capacity", async () => {
  const f = await confirmed();
  const read = f.native.ports.request;
  f.native.ports.request = async (call, signal) => {
    const reply = await read(call, signal);
    if (call.method === "thread/turns/list" && call.limit === 1) unlinkSync(f.marker);
    return reply;
  };
  expect((await f.observe()).ok).toBeFalse();
  expect(await f.stored()).toEqual([f.worker]);
});
