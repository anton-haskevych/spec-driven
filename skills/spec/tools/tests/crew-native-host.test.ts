import { test, expect } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { nativeCrew } from "../runtime/codex/native-crew";
import { captureShutdown } from "../runtime/codex/worker-shutdown";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";

function worker(cwd: string): WorkerHandle {
  return { session: { source: LOCAL_CODEX, id: "worker" }, turn: "original",
    reservation: { repository: "/work/repo/.git", source: LOCAL_CODEX, run: "run-alpha.md", generation: "g",
      slot: 1, launchKey: "a", revision: "sha256:" + "a".repeat(64), machine: "mac", user: "me",
      target: { kind: "execute", spec: "alpha", id: "1" }, cwd } };
}

const ok = (value: unknown) => ({ ok: true as const, value });
const page = (...data: unknown[]) => ok({ data, nextCursor: null });

function helperFixture(lane: string) {
  const idle = { ...nativeThread("idle", lane, "worker").thread, sessionId: "worker" };
  const unloaded = { ...nativeThread("unloaded", lane, "worker").thread, sessionId: "unloaded", status: { type: "notLoaded" } };
  const legacy = { ...nativeThread("legacy", lane, "worker").thread, sessionId: "worker" };
  const helpers = [idle, unloaded, legacy];
  const actions: Record<string, unknown>[] = [];
  const change: Record<"listed" | "detail", Record<string, unknown>> = { listed: {}, detail: {} };
  const history = { unloaded: false, wrong: false, changedRoot: false, active: false, terminal: false, missing: false,
    omitted: false, extra: false, finals: 1, helperFinals: 1 };
  function read(method: string, params: Record<string, unknown>) {
    const helper = helpers.find(h => h.id === params.threadId);
    if (method === "thread/list") {
      if (params.archived) return page();
      const listed = { ...idle, sessionId: idle.id, forkedFromId: null, threadSource: null,
        status: history.active ? { type: "active" } : idle.status, ...change.listed };
      const rows = history.omitted ? [listed, legacy] : [listed, unloaded, legacy];
      return history.extra ? page(...rows, { ...legacy, id: "extra" }) : page(...rows);
    }
    if (method === "thread/backgroundTerminals/list") {
      if (history.terminal && helper === legacy) return page({ processId: "123" });
      if (history.unloaded && (!helper || helper.status.type === "notLoaded")) return { ok: false as const, reason: "thread not found" };
      return page();
    }
    if (!helper) return;
    if (method === "thread/read") return ok({ thread: helper === idle ? { ...idle, ...change.detail } : helper });
    if (method === "thread/turns/list") return page({ id: "help", status: "completed" });
    if (method === "thread/items/list") return history.missing ? page() :
      page({ turnId: "help", item: { id: "start", type: "userMessage" } },
        ...Array.from({ length: history.helperFinals }, (_, i) =>
          ({ turnId: "help", item: { type: "agentMessage", phase: "final_answer", id: "done" + i, text: "finished" } })),
        ...(helper === idle ? actions.map(item => ({ turnId: "help", item })) : []));
    throw Error(method);
  }
  return { history, change, helpers, read, unloaded, actions };
}

function nativeFixture() {
  const cwd = "/work/repo";
  const lane = "/work/trees/alpha-pr-a";
  const own = { source: LOCAL_CODEX, id: "controller" };
  const { history, change, helpers, read, actions } = helperFixture(lane);
  const rootActions: Record<string, unknown>[] = [];
  const followups: { id: string; status: string; actions?: object[] }[] = [];
  let launched = false;
  let name: string | undefined;
  let input: unknown;
  let status = "inProgress";
  let turn = "original";
  const calls: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push(method);
    const response = read(method, params);
    if (response) return response;
    const active = { type: "active", activeFlags: [] };
    const thread = { ...nativeThread(history.changedRoot ? "other" : "worker", lane).thread, name, turns: [],
      status: history.unloaded ? { type: "notLoaded" } : !launched || status !== "inProgress" ? { type: "idle" } : active };
    const request = { turnId: turn, item: { type: "userMessage", content: history.wrong ? JSON.parse(JSON.stringify(input).replace("execute alpha 1", "execute beta 1")) : input, id: "request" } };
    switch (method) {
      case "thread/loaded/list": return launched && !history.unloaded ? page("controller", "worker") : page("controller");
      case "thread/start": return ok({ cwd: lane, thread });
      case "thread/read": return params.threadId === "worker" ? ok({ thread }) :
        ok({ thread: { ...nativeThread("controller", cwd).thread, status: active } });
      case "thread/name/set": name = String(params.name); return ok({});
      case "turn/start": input = params.input; launched = true; return ok({ turn: { id: turn, status } });
      case "thread/turns/list": return launched ? page(...followups, { id: turn, status }) : page();
      case "thread/items/list": {
        const later = followups.find(item => item.id === params.turnId);
        if (later) return page(...[...later.actions ?? [], { type: "userMessage", id: "followup", content: [{ type: "text", text: "Continue this work" }] }]
          .map(item => ({ turnId: later.id, item })));
        if (status === "inProgress" || params.cursor) return page(request);
        const items = [
          ...Array.from({ length: history.finals }, (_, i) =>
            ({ type: "agentMessage", phase: "final_answer", text: "handed off", id: "answer" + i })),
          ...rootActions,
          ...helpers.map(h => ({ type: "subAgentActivity", kind: "completed", agentThreadId: h.id, id: h.id })),
          { type: "commandExecution", cwd: lane, source: "agent", command: "bun check", processId: null,
            status: "completed", exitCode: 0, id: "check" },
          ...Array.from({ length: 4 }, (_, i) => ({ type: "userMessage", content: [{ type: "text", text: "Correction" }], id: "note" + i })),
        ];
        return ok({ data: items.map(item => ({ turnId: turn, item })), nextCursor: "first" });
      }
      default: throw Error(method);
    }
  }};
  const handles: WorkerHandle[] = [];
  const host = nativeCrew({ own, cwd, root: "/plugin", revision: "sha256:" + "a".repeat(64), rpc, workers: () => handles });
  return { history, change, host, lane, calls, handles, actions, rootActions, followups, complete(next = "completed") { status = next; },
    replace() { turn = "new-turn"; }, input: () => JSON.stringify(input) };
}

async function completedWorker(status = "completed", finals = 1, helperFinals = 1) {
  const f = nativeFixture();
  await f.host.refresh();
  const result = await f.host.launch({ cwd: f.lane, title: "alpha execute 1", brief: "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · phase 1 · tree " + f.lane + "\nMerge back to feat/alpha.",
    args: ["execute", "alpha", "1"] });
  expect(result.ok).toBe(true);
  expect(f.input()).toContain("Merge back to feat/alpha.");
  expect(f.input()).not.toContain("GIT_ALLOW_PROTOCOL");
  const original = worker(f.lane);
  f.handles.push(original);
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBe(false);
  Object.assign(f.history, { finals, helperFinals });
  f.complete(status);
  f.history.unloaded = true;
  await f.host.refresh();
  const jobs = f.host.agents();
  expect(jobs.ok && jobs.value[0]?.state).toBe(status === "completed" ? "done" : "failed");
  if (finals) expect(f.host.lastTurn("codex-worker")).toBe("handed off");
  expect(await f.host.confirm(original)).toBe(true);
  return { ...f, original };
}

test("completed native sleeps let the worker and its helper close without hiding unfinished activity", async () => {
  const f = await completedWorker();
  const sleep = { type: "sleep", id: "pause", durationMs: 900000, startedAtMs: 1000, completedAtMs: 901012 };
  f.rootActions.push(sleep);
  f.actions.push({ ...sleep, id: "helper-pause", completedAtMs: 5000 });
  expect(await f.host.confirm(f.original)).toBeTrue();
  for (const fault of [{ completedAtMs: null }, { completedAtMs: 999 }, { durationMs: -1 }, { type: "unknown" }]) {
    f.actions.push({ ...sleep, ...fault, id: "next" });
    expect(await f.host.confirm(f.original)).toBeFalse();
    f.actions.pop();
  }
});

test("settled browser calls in a worker and its helpers allow close-out, outstanding calls do not", async () => {
  const f = await completedWorker();
  const call = { type: "mcpToolCall", server: "chrome-devtools", tool: "take_snapshot", id: "snapshot",
    status: "completed", result: { content: [] }, error: null };
  f.rootActions.push(call);
  f.actions.push({ ...call, id: "helper-call", tool: "close_page" });
  expect(await f.host.confirm(f.original)).toBeTrue();
  for (const history of [f.rootActions, f.actions]) {
    history.push({ ...call, id: "working", status: "inProgress", result: null });
    expect(await f.host.confirm(f.original)).toBeFalse();
    history.pop();
  }
});

test("a helper may interact with its direct parent without claiming it as a child", async () => {
  const f = await completedWorker();
  const interaction = { id: "message", type: "subAgentActivity", kind: "interacted", agentThreadId: "worker" };
  f.actions.push(interaction);
  expect(await f.host.confirm(f.original)).toBeTrue();
  for (const fault of [
    { ...interaction, agentThreadId: "unrelated" },
    { ...interaction, agentThreadId: "legacy" },
    { ...interaction, kind: "started" },
    { type: "collabAgentToolCall", tool: "spawnAgent", status: "completed", senderThreadId: "idle",
      receiverThreadIds: ["worker"], agentsStates: {} },
  ]) {
    f.actions.push({ ...fault, id: "conflict" });
    expect(await f.host.confirm(f.original), JSON.stringify(fault)).toBeFalse();
    f.actions.pop();
  }
});

test("a resumed execution retains the original assignment and checks shutdown across turns", async () => {
  const f = await completedWorker("interrupted");
  f.followups.push({ id: "continued", status: "completed" });
  expect(await f.host.confirm(f.original)).toBeFalse();
  await f.host.refresh();
  expect(await f.host.confirm(f.original)).toBeTrue();
  f.history.wrong = true;
  expect(await f.host.confirm(f.original)).toBeFalse();
  f.history.wrong = false;
  f.followups.unshift({ id: "again", status: "completed" });
  expect(await f.host.confirm(f.original)).toBeFalse();
  await f.host.refresh();
  expect(await f.host.confirm(f.original)).toBeTrue();
  f.followups[1]!.actions = [{ type: "commandExecution", id: "still-running", status: "inProgress" }];
  expect(await f.host.confirm(f.original)).toBeFalse();
  f.followups[1]!.actions = [];
  f.followups[0]!.status = "inProgress";
  expect(await f.host.confirm(f.original)).toBeFalse();
});

test("a normal native worker receives the same project brief and only its recorded assignment may close", async () => {
  const f = await completedWorker();
  const { original } = f;
  for (const key of ["active", "terminal", "missing", "wrong", "changedRoot", "omitted", "extra"] as const) {
    f.history[key] = true;
    expect(await f.host.confirm(original), key).toBeFalse();
    f.history[key] = false;
  }
  for (const side of ["listed", "detail"] as const) {
    for (const fault of [{ sessionId: "unrelated" }, { source: null }, { cwd: "/other" },
      { updatedAt: 42 }, { status: { type: "notLoaded" } }, nativeThread("idle", f.lane, "other").thread]) {
      f.change[side] = fault;
      expect(await f.host.confirm(original), side + " " + JSON.stringify(fault)).toBeFalse();
    }
    f.change[side] = {};
  }
  f.change.detail = { id: "legacy" };
  expect(await f.host.confirm(original)).toBeFalse();
  f.change.detail = {};
  expect(await f.host.confirm(original)).toBeTrue();
  f.handles[0] = { ...original, reservation: { ...original.reservation, launchKey: "replacement" } };
  expect(await f.host.confirm(original)).toBeFalse();
  f.handles[0] = original;
  f.replace();
  expect(await f.host.confirm(original)).toBeFalse();
  expect(f.calls).not.toContain("thread/archive");
  expect(f.calls.filter(m => m === "turn/start")).toHaveLength(1);
  await f.host.refresh();
  const jobs = f.host.agents();
  expect(jobs.ok && jobs.value[0]?.state).toBe("blocked");
});

test("shutdown capture accepts an idle self-ID listing only with verified spawn evidence", async () => {
  const handle = worker("/lane");
  const f = helperFixture(handle.reservation.cwd);
  const capture = () => captureShutdown({ handle, signal: new AbortController().signal,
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
  const stopped = () => f.host.stopped?.([f.original]);
  for (const key of ["active", "terminal", "missing", "wrong", "changedRoot"] as const) {
    f.history[key] = true;
    expect(await stopped(), key).toEqual([]);
    f.history[key] = false;
  }
  expect(await stopped()).toEqual([f.original]);
  expect(await f.host.confirm(f.original)).toBeTrue();
  f.replace();
  expect(await stopped()).toEqual([]);
});

test.each(["completed", "failed", "interrupted"])("%s execute shutdown is independent of reports", async status => {
  for (const [root, helper] of [[0, 2], [1, 0], [2, 1]] as const) {
    const f = await completedWorker(status, root, helper);
    f.history.finals = 2 - root;
    f.history.helperFinals = 2 - helper;
    expect(await f.host.confirm(f.original)).toBeTrue();
    f.history.terminal = true;
    expect(await f.host.confirm(f.original)).toBeFalse();
    f.history.terminal = false;
    f.complete("inProgress");
    f.history.unloaded = false;
    expect(await f.host.confirm(f.original)).toBeFalse();
  }
});
