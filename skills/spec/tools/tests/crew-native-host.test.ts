import { test, expect } from "bun:test";
import { captureShutdown } from "../runtime/codex/worker-shutdown";
import { knownWorker } from "../crew/worker-identity";
import { nativeThread } from "./codex-fixture";
import { codexAnswer, codexOn, completedWorker, helperFixture, worker as workerRow } from "./crew-native-fixture";

test("workers are read by their own threads, without scanning unrelated loaded ones", async () => {
  const f = await completedWorker();
  f.calls.length = 0;
  expect(await f.closes(f.original)).toBeTrue();
  expect(f.calls).not.toContain("thread/loaded/list");
});

test("completed native sleeps let the worker and its helper close without hiding unfinished activity", async () => {
  const f = await completedWorker();
  const sleep = { type: "sleep", id: "pause", durationMs: 900000, startedAtMs: 1000, completedAtMs: 901012 };
  f.rootActions.push(sleep);
  f.actions.push({ ...sleep, id: "helper-pause", completedAtMs: 5000 });
  expect(await f.closes(f.original)).toBeTrue();
  for (const fault of [{ completedAtMs: null }, { completedAtMs: 999 }, { durationMs: -1 }, { type: "unknown" }]) {
    f.actions.push({ ...sleep, ...fault, id: "next" });
    expect(await f.closes(f.original)).toBeFalse();
    f.actions.pop();
  }
});

test("settled browser calls in a worker and its helpers allow close-out, outstanding calls do not", async () => {
  const f = await completedWorker();
  const call = { type: "mcpToolCall", server: "chrome-devtools", tool: "take_snapshot", id: "snapshot",
    status: "completed", result: { content: [] }, error: null };
  f.rootActions.push(call);
  f.actions.push({ ...call, id: "helper-call", tool: "close_page" });
  expect(await f.closes(f.original)).toBeTrue();
  for (const history of [f.rootActions, f.actions]) {
    history.push({ ...call, id: "working", status: "inProgress", result: null });
    expect(await f.closes(f.original)).toBeFalse();
    history.pop();
  }
});

test("a helper may interact with its direct parent without claiming it as a child", async () => {
  const f = await completedWorker();
  const interaction = { id: "message", type: "subAgentActivity", kind: "interacted", agentThreadId: "worker" };
  f.actions.push(interaction);
  expect(await f.closes(f.original)).toBeTrue();
  for (const fault of [
    { ...interaction, agentThreadId: "unrelated" },
    { ...interaction, agentThreadId: "legacy" },
    { ...interaction, kind: "started" },
    { type: "collabAgentToolCall", tool: "spawnAgent", status: "completed", senderThreadId: "idle",
      receiverThreadIds: ["worker"], agentsStates: {} },
  ]) {
    f.actions.push({ ...fault, id: "conflict" });
    expect(await f.closes(f.original), JSON.stringify(fault)).toBeFalse();
    f.actions.pop();
  }
});

test("a resumed execution retains the original assignment and checks shutdown across turns", async () => {
  const f = await completedWorker("interrupted");
  const lastTurn = async () => (await f.codex.list([knownWorker(f.original)]))[0]?.lastTurn;
  const before = await lastTurn();
  f.followups.push({ id: "continued", status: "completed" });
  expect(await lastTurn()).not.toBe(before);
  expect(await f.closes(f.original)).toBeTrue();
  f.history.wrong = true;
  expect(await f.closes(f.original)).toBeFalse();
  f.history.wrong = false;
  f.followups.unshift({ id: "again", status: "completed" });
  expect(await f.closes(f.original)).toBeTrue();
  f.followups[1]!.actions = [{ type: "commandExecution", id: "still-running", status: "inProgress" }];
  expect(await f.closes(f.original)).toBeFalse();
  f.followups[1]!.actions = [];
  f.followups[0]!.status = "inProgress";
  expect(await f.closes(f.original)).toBeFalse();
});

const desktopInput = { type: "functionCallOutput", id: "fco_delegate", namespace: "codex_app", name: "send_message_to_thread",
  startedAtMs: 2000, completedAtMs: 2000,
  output: "<codex_delegation>\n  <source_thread_id>controller</source_thread_id>\n  <input>Finish handoff</input>\n</codex_delegation>" };

test("an idle daemon can verify a settled Desktop follow-up but cannot claim a running turn has stopped", async () => {
  const f = await completedWorker();
  const input = desktopInput;
  f.followups.push({ id: "desktop", status: "completed", input });
  expect(await f.closes(f.original)).toBeTrue();
  const latest = f.followups[0]!;
  for (const change of [{ completedAtMs: null }, { name: "other" }, { namespace: "other" }, { output: "some tool output" }]) {
    latest.input = { ...input, ...change };
    expect(await f.closes(f.original)).toBeFalse();
  }
  latest.input = input;
  latest.status = "interrupted";
  latest.completedAt = null;
  expect(await f.closes(f.original)).toBeFalse();
  expect(await codexAnswer(f.rpc, f.original)).toBe("? its last turn may still be active in another Codex client");
  latest.status = "completed";
  latest.completedAt = 3;
  f.followups.unshift({ id: "daemon-resume", status: "completed" });
  expect(await f.closes(f.original)).toBeTrue();
  f.history.wrong = true;
  expect(await f.closes(f.original)).toBeFalse();
});

test("a normal native worker receives the same project brief and only its recorded assignment may close", async () => {
  const f = await completedWorker();
  const { original } = f;
  for (const key of ["active", "terminal", "missing", "wrong", "changedRoot", "omitted", "extra"] as const) {
    f.history[key] = true;
    expect(await f.closes(original), key).toBeFalse();
    f.history[key] = false;
  }
  for (const side of ["listed", "detail"] as const) {
    for (const fault of [{ sessionId: "unrelated" }, { source: null }, { cwd: "/other" },
      { updatedAt: 42 }, { status: { type: "notLoaded" } }, nativeThread("idle", f.lane, "other").thread]) {
      f.change[side] = fault;
      expect(await f.closes(original), side + " " + JSON.stringify(fault)).toBeFalse();
    }
    f.change[side] = {};
  }
  f.change.detail = { id: "legacy" };
  expect(await f.closes(original)).toBeFalse();
  f.change.detail = {};
  expect(await f.closes(original)).toBeTrue();
  f.replace();
  expect(await f.closes(original)).toBeFalse();
  expect(f.calls).not.toContain("thread/archive");
  expect(f.calls.filter(m => m === "turn/start")).toHaveLength(1);
});

test("shutdown capture accepts an idle self-ID listing only with verified spawn evidence", async () => {
  const f = helperFixture("/lane");
  const capture = () => captureShutdown({ worker: { id: "worker", cwd: "/lane", turn: "original" }, signal: new AbortController().signal,
    read: async ({ method, ...params }) => f.read(method, params) ?? { ok: false, reason: "unexpected request" } });
  expect(await capture()).toBeUndefined();
  f.unloaded.status.type = "idle";
  expect(await capture()).toBeDefined();
  f.change.listed = { source: null };
  expect(await capture()).toBeUndefined();
});

test("only verified shutdown frees a retained native attempt without a usable handoff", async () => {
  const f = await completedWorker();
  f.history.finals = 0;
  const reasons = { active: "x", terminal: "x", missing: "x", wrong: "x", changedRoot: "x" };
  for (const key of ["active", "terminal", "missing", "wrong", "changedRoot"] as const) {
    f.history[key] = true;
    reasons[key] = await codexAnswer(f.rpc, f.original);
    f.history[key] = false;
  }
  expect(reasons).toEqual({ active: "? helper still active or unknown: idle", terminal: "? running terminal for legacy",
    missing: "? incomplete helper history for idle", wrong: "? original worker assignment changed",
    changedRoot: "? the thread no longer matches this launch" });
  expect(await codexAnswer(f.rpc, f.original)).toBe("turn-finished");
  expect(await f.closes(f.original)).toBeTrue();
  f.replace();
  expect(await codexAnswer(f.rpc, f.original)).toBe("? Worker turn changed. Preserve the original assignment.");
});

test("a worker whose launch nobody recorded is judged by its own thread, never by its absence", async () => {
  const f = await completedWorker();
  const orphan = (handle = f.original) => codexAnswer(f.rpc, handle, false);
  expect(await orphan()).toBe("turn-finished");
  f.history.terminal = true;
  expect(await orphan()).toBe("? running terminal for legacy");
  f.history.terminal = false;
  const other = { ...f.original, target: "2", title: "alpha execute 2" };
  expect(await orphan(other)).toBe("? the thread no longer matches this launch");
  f.complete("inProgress");
  expect(await orphan()).toBe("? its last turn may still be active in another Codex client");
  f.history.unloaded = false;
  expect(await orphan()).toBe("running");
});

test.each(["completed", "failed", "interrupted"])("%s execute shutdown is independent of reports", async status => {
  for (const [root, helper] of [[0, 2], [1, 0], [2, 1]] as const) {
    const f = await completedWorker(status, root, helper);
    f.history.finals = 2 - root;
    f.history.helperFinals = 2 - helper;
    expect(await f.closes(f.original)).toBeTrue();
    f.history.terminal = true;
    expect(await f.closes(f.original)).toBeFalse();
    f.history.terminal = false;
    f.complete("inProgress");
    f.history.unloaded = false;
    expect(await f.closes(f.original)).toBeFalse();
  }
});

test("a worker's end proof needs every helper to be seen idle, and the turn it was sent with", async () => {
  const f = helperFixture("/lane");
  const turns = { data: [{ id: "original", status: "inProgress" }], nextCursor: null };
  const host = codexOn({ close() {}, request: async (method, params) => method === "thread/turns/list" && params.threadId === "worker"
    ? { ok: true, value: turns } : f.read(method, params) ?? { ok: false, reason: "unexpected request" } });
  const known = knownWorker(workerRow("/lane"));
  expect(await host.endProof?.(known)).toBeUndefined();
  f.unloaded.status.type = "idle";
  expect(await host.endProof?.(known)).toBeString();
  expect(await host.endProof?.({ id: known.id, title: known.title })).toBeUndefined();
});
