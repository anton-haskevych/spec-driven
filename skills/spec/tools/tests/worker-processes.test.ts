import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { prepareWorkerProof } from "./support/runtime/codex/worker-proof";
import type { WorkerHandle } from "../crew/worker-ownership";
import { WorkerProcessReceipt } from "./support/runtime/codex/worker-processes";
import { createTree, type Tree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";
import { execution } from "./supervised-worker-fixture";
import { processFixture } from "./worker-process-fixture";

let tree: Tree;
let handle: WorkerHandle;
beforeEach(async () => {
  tree = createTree("worker-process-");
  handle = await lifecycleFixture(tree).owned();
});
afterEach(() => tree.cleanup());

test("only the pinned supervisor and a complete live three-generation sample issue a receipt", () => {
  type Sample = ReturnType<typeof processFixture>;
  const changes: Array<(f: Sample) => void> = [
    f => { f.ancestor.command += "-other"; },
    f => { f.listing.stdout = f.listing.stdout.replace("03:38:22", "03:38:23"); },
    f => { f.listing.stdout = f.rows.join(""); },
    f => { f.listing.stdout = f.parent + f.rows.slice(0, 2).join(""); },
    f => { f.listing.stdout += f.rows[0]; },
    f => { f.listing.stdout = f.listing.stdout.replace("03:40:49", "03:40:50"); },
    f => { f.listing.stdout = f.listing.stdout.replace("/trial/bun", "/other/bun"); },
    f => { f.listing.stdout = f.listing.stdout.replace("20365 73436", "20365 12345"); },
    f => { f.trial.markers[1]!.key = crypto.randomUUID(); },
    f => { f.trial.markers[1]!.pid = f.trial.markers[0]!.pid; },
    f => { f.trial.markers[2]!.ppid = f.trial.markers[0]!.pid; },
    f => { f.trial.markers.pop(); },
    f => { f.trial.markers[0]!.pid = 0; },
    f => { f.trial.markers[0]!.at = "bad"; },
  ];
  for (const change of changes) {
    const sample = processFixture(handle);
    change(sample);
    expect(sample.capture()).toBeUndefined();
  }
});

test("a yielded receipt cannot cover another execution, worker or turn, or a retained terminal handle", async () => {
  const f = processFixture(handle, "yielded");
  const receipt = f.capture();
  expect(receipt).toBeDefined();
  f.listing.stdout = f.parent;
  const signal = new AbortController().signal;
  const check = (saved = handle, items = [f.item]) => WorkerProcessReceipt.check(receipt, saved, signal, items);
  for (const saved of [
    { ...handle, turn: "later" }, { ...handle, session: { ...handle.session, id: "other" } },
    { ...handle, reservation: { ...handle.reservation, generation: "restarted" } },
  ]) expect((await check(saved)).ok).toBeFalse();
  for (const change of [
    { id: "other" }, { command: f.item.command + " &" }, { cwd: "/elsewhere" }, { status: "inProgress" },
    { exitCode: 1 }, { processId: null }, { processId: "other" }, { type: "otherTool" },
  ]) expect((await check(handle, [{ ...f.item, ...change }])).ok).toBeFalse();
  expect((await check(handle, [])).ok).toBeFalse();
  expect((await check(handle, [f.item, f.item])).ok).toBeFalse();
  expect((await WorkerProcessReceipt.check(receipt, handle, AbortSignal.abort(), [f.item])).ok).toBeFalse();
  expect(f.runner.calls).toHaveLength(2);
  expect(await check()).toMatchObject({ ok: true, value: { foreground: "clear", descendants: "clear" } });
  expect(f.runner.calls.flat().join(" ")).not.toContain(f.item.processId!);
});

test("only an unchanged ancestor and a second clean absence check can clear the marked PIDs", async () => {
  const f = processFixture(handle, "yielded");
  const receipt = f.capture();
  expect(receipt).toBeDefined();
  const check = () => WorkerProcessReceipt.check(receipt, handle, new AbortController().signal, [f.item]);
  for (const stdout of ["", f.parent + f.parent, f.parent + "bad", f.parent.replace("03:38:22", "03:38:23"),
    f.parent.replace("supervisor", "other"), f.parent + f.rows[2]!.replace("03:41:51", "03:41:52")]) {
    f.listing.stdout = stdout;
    expect((await check()).ok).toBeFalse();
  }
  f.listing.stdout = f.parent;
  for (const result of [{ code: 0 }, { code: 127 }, { code: 1, stderr: "denied" }, { code: 1, stdout: "21011" }]) {
    Object.assign(f.absent, { stderr: "", stdout: "" }, result);
    expect((await check()).ok).toBeFalse();
  }
});

function streamed() {
  const f = processFixture(handle, "yielded");
  const monitor = WorkerProcessReceipt.watch(handle, f.ancestor, f.runner, f.trial);
  if (!monitor) throw Error("missing supervisor");
  const { start, frame } = execution(handle, f.item.command, f.trial.processId);
  const started = frame("item/started", start);
  const end = { ...start, status: "completed", exitCode: 0, durationMs: 20, aggregatedOutput: "" };
  const completed = frame("item/completed", end);
  const capture = () => monitor.capture(f.trial.markers);
  return { ...f, capture, started, completed, end, observe: monitor.observe };
}

test("a pinned stream needs a unique command start on the owned thread and turn before live capture", () => {
  for (const change of ["thread", "turn", "source", "command", "cwd", "duplicate", "finished", "short"]) {
    const f = streamed();
    const { params } = f.started;
    if (change === "thread") params.threadId = "other";
    if (change === "turn") params.turnId = "later";
    if (change === "source") params.item.source = "userShell";
    if (change === "command") params.item.command += " &";
    if (change === "cwd") params.item.cwd = "/elsewhere";
    if (change === "short") f.trial.markers.pop();
    f.observe(f.started);
    if (change === "duplicate") f.observe(f.started);
    if (change === "finished") f.observe(f.completed);
    expect(f.capture()).toBeUndefined();
  }
});

test("a live sample needs matching completion and independent history, and a replay revokes it", async () => {
  const f = streamed();
  f.observe(f.started);
  const receipt = f.capture();
  expect(receipt).toBeDefined();
  expect(f.capture()).toBeUndefined();
  const signal = new AbortController().signal;
  const check = (patch = {}) => WorkerProcessReceipt.check(receipt, handle, signal, [{ ...f.end, ...patch }], "completed");
  expect((await check()).ok).toBeFalse();
  f.observe(f.completed);
  for (const patch of [{ id: "other" }, { command: f.item.command + " &" }, { source: "agent" },
    { processId: null }, { processId: "45678" }, { status: "failed", exitCode: null }]) {
    expect((await check(patch)).ok).toBeFalse();
  }
  expect(await check()).toMatchObject({ value: { foreground: "present", descendants: "present" } });
  f.listing.stdout = f.parent + f.rows[2];
  expect(await check()).toMatchObject({ value: { foreground: "clear", descendants: "present" } });
  f.listing.stdout = f.parent;
  expect(await check()).toMatchObject({ value: { foreground: "clear", descendants: "clear" } });
  f.observe(f.completed);
  expect((await check()).ok).toBeFalse();
});

test("a failed stream item only proves process absence for interruption, even after the tree exits", async () => {
  const f = streamed();
  f.observe(f.started);
  const receipt = f.capture();
  const item = { ...f.end, status: "failed", exitCode: null };
  f.observe({ ...f.completed, params: { ...f.completed.params, item } });
  f.listing.stdout = f.parent;
  const signal = new AbortController().signal;
  expect((await WorkerProcessReceipt.check(receipt, handle, signal, [item], "completed")).ok).toBeFalse();
  expect((await WorkerProcessReceipt.check(receipt, handle, signal, [f.end], "completed")).ok).toBeFalse();
  expect(await WorkerProcessReceipt.check(receipt, handle, signal, [item], "interrupted"))
    .toMatchObject({ value: { foreground: "clear", descendants: "clear" } });
});

test("mismatched completion cannot rebind a pinned command even if history echoes it", async () => {
  for (const change of ["thread", "turn", "id", "processId", "command", "source"]) {
    const f = streamed();
    f.observe(f.started);
    const receipt = f.capture();
    const { params } = f.completed;
    if (change === "thread") params.threadId = "other";
    else if (change === "turn") params.turnId = "later";
    else params.item[change] = "other";
    f.observe(f.completed);
    f.listing.stdout = f.parent;
    expect((await WorkerProcessReceipt.check(receipt, handle, new AbortController().signal, [params.item])).ok).toBeFalse();
  }
});

test("the native stream rejects extra fields, missing payloads and contradictory command actions", () => {
  for (const change of [
    { id: 0 }, { extra: true }, { params: { extra: true } }, { params: { item: { source: undefined } } },
    { params: { item: { id: "foreign" } } }, { params: { item: { source: "agent" } } },
    { params: { item: { durationMs: 1 } } }, { params: { item: { aggregatedOutput: "already ran" } } },
    { params: { item: { commandActions: [] } } },
    { params: { item: { commandActions: [{ type: "unknown", command: "other" }] } } },
  ]) {
    const f = streamed();
    const { params } = f.started;
    const patch = change.params;
    f.observe({ ...f.started, ...change, params: { ...params, ...patch, item: { ...params.item, ...patch?.item } } });
    expect(f.capture(), JSON.stringify(change)).toBeUndefined();
  }
});

test("completion and history must match the full native command item", async () => {
  const f = streamed();
  f.observe(f.started);
  const receipt = f.capture();
  f.observe(f.completed);
  f.listing.stdout = f.parent;
  for (const patch of [{ command: f.item.command }, { durationMs: -1 }, { commandActions: [] }, { extra: 1 }]) {
    expect((await WorkerProcessReceipt.check(receipt, handle, new AbortController().signal,
      [{ ...f.end, ...patch }], "completed")).ok).toBeFalse();
  }
});

test("a malformed completion cannot count even when independent history repeats it", async () => {
  for (const patch of [
    { commandActions: [] }, { aggregatedOutput: null }, { durationMs: -1 }, { durationMs: 0.5 },
    { exitCode: null }, { processId: 1234 }, { extra: "unverified" },
  ]) {
    const f = streamed();
    f.observe(f.started);
    const receipt = f.capture();
    const item = { ...f.end, ...patch };
    f.observe({ ...f.completed, params: { ...f.completed.params, item } });
    expect((await WorkerProcessReceipt.check(receipt, handle, new AbortController().signal,
      [item], "completed")).ok).toBeFalse();
  }
});

test("early notifications cannot bypass ownership, live capture, the trial marker or connection continuity", async () => {
  const origin = realpathSync.native(tree.root);
  const script = join(origin, "process-tree.ts");
  copyFileSync(join(import.meta.dir, "fixtures/codex-lifecycle/short-process-tree.ts"), script);
  const writerGeneration = crypto.randomUUID();
  for (const fault of ["thread", "turn", "reverse", "early end", "duplicate", "input", "disconnect", "marker", "overflow"]) {
    tree.write("spec-driven-worker-trial", writerGeneration);
    const f = processFixture(handle);
    const proof = prepareWorkerProof(origin, { writerGeneration, supervisor: f.ancestor }, f.runner);
    if (!proof || !proof.arm(handle.session.id)) throw Error("not armed");
    expect(proof.arm(handle.session.id)).toBeFalse();
    const { start, frame } = execution(handle, [process.execPath, script, handle.reservation.launchKey].join(" "), null);
    const begin = frame("item/started", start);
    const end = frame("item/completed", { ...start, status: "completed", exitCode: 0, durationMs: 2, aggregatedOutput: "" });
    if (fault === "reverse") proof.observe(end);
    if (fault === "turn") begin.params.turnId = "other";
    proof.observe(begin);
    if (fault === "early end") proof.observe(end);
    if (fault === "duplicate") proof.observe(begin);
    if (fault === "input") proof.observe({ method: "item/tool/requestUserInput", id: 0, params: begin.params });
    if (fault === "disconnect") proof.disconnected();
    if (fault === "marker") tree.write("spec-driven-worker-trial", crypto.randomUUID());
    if (fault === "overflow") for (let i = 0; i < 16; i++) proof.observe(frame("item/started", { type: "reasoning" }));
    const other = { ...handle, session: { ...handle.session, id: "other" } };
    expect(await proof.collect(fault === "thread" ? other : handle)).toBeUndefined();
    expect(f.runner.calls.every(argv => argv.at(-1) === String(f.ancestor.pid))).toBeTrue();
  }
});
