import { test, expect } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { nativeCrew } from "../runtime/codex/native-crew";
import { captureShutdown } from "../runtime/codex/worker-shutdown";
import { bootstrapPin, type WorkerHandle } from "../crew/worker-ownership";
import { assignmentDigest } from "../runtime/codex/worker-start-native";
import { assignmentTurns } from "../runtime/codex/ordinary-history";
import { handoffCaller, handoffOperation } from "../runtime/codex/worker-handoff";
import { deliverWorkerMessage } from "../runtime/codex/worker-message";
import { crewRequest } from "../runtime/codex/ordinary-crew";
import { ordinaryRequest } from "../runtime/codex/invocation";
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
  const followups: { id: string; status: string; actions?: object[]; input?: object; completedAt?: number | null }[] = [];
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
      status: history.unloaded ? { type: "notLoaded" } : !launched || (followups[0]?.status ?? status) !== "inProgress" ? { type: "idle" } : active };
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
        if (later) return page(...[...later.actions ?? [], later.input ?? { type: "userMessage", id: "followup", content: [{ type: "text", text: "Continue this work" }] }]
          .map(item => ({ turnId: later.id, item })));
        if (status === "inProgress" || params.cursor || params.sortDirection === "asc") return page(request);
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
  return { history, change, host, lane, calls, handles, actions, rootActions, followups, rpc, complete(next = "completed") { status = next; },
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

test("wait and roster use recorded workers without scanning unrelated loaded threads", async () => {
  const f = await completedWorker();
  f.calls.length = 0;
  await f.host.refresh("wait");
  expect(f.host.agents().ok).toBeFalse();
  const sample = await f.host.observe!(["codex-worker"]);
  expect(sample.ok && sample.value[0]?.state).toBe("done");
  await f.host.refresh("roster");
  const roster = f.host.agents();
  expect(roster.ok && roster.value[0]?.state).toBe("done");
  expect(f.calls).not.toContain("thread/loaded/list");
  await f.host.refresh();
  expect(f.calls).toContain("thread/loaded/list");
});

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

async function assignedWorker() {
  const f = await completedWorker();
  const { reservation: r, session } = f.original;
  r.checkout = { branch: "feat/alpha-pr-a", head: "c".repeat(40), hold: false };
  r.checkout.bootstrap = bootstrapPin(r, session, assignmentDigest(JSON.parse(f.input())));
  return f;
}

const desktopInput = { type: "functionCallOutput", id: "fco_delegate", namespace: "codex_app", name: "send_message_to_thread",
  startedAtMs: 2000, completedAtMs: 2000,
  output: "<codex_delegation>\n  <source_thread_id>controller</source_thread_id>\n  <input>Finish handoff</input>\n</codex_delegation>" };

test("a Desktop handoff requires the retained assignment and active caller in the original worktree", async () => {
  const f = await assignedWorker();
  f.followups.push({ id: "desktop", status: "interrupted", completedAt: null, input: desktopInput });
  const caller = { ref: f.original.session, cwd: f.lane, status: "busy", observedAt: "now",
    changedAt: "now", changedFrom: "updatedAt" } as const;
  const verify = async (open: boolean) => handoffCaller(f.rpc, f.original, await assignmentTurns(f.rpc, f.original),
    async (_, id, cwd) => {
      expect([id, cwd]).toEqual(["worker", f.lane]);
      if (open) return caller;
    });
  expect(await verify(true)).toEqual(caller);
  const host = nativeCrew({ own: f.original.session, cwd: f.lane, root: "/updated", revision: f.original.reservation.revision,
    desktopWorker: caller, rpc: f.rpc, workers: () => [f.original] });
  await host.refresh("sessions");
  expect(host.sessions.find(s => s.sessionId === "codex-worker")?.status).toBe("busy");
  await expect(verify(false)).rejects.toThrow("client that owns");
  f.followups[0]!.completedAt = 5;
  await expect(verify(true)).rejects.toThrow("client that owns");
  f.followups[0]!.completedAt = null;
  f.original.reservation.checkout!.bootstrap = "0".repeat(64);
  await expect(verify(true)).rejects.toThrow("original worker input changed");
});

test("shared handoff reads stay on the assigned phase and recovery cannot start work or take over", () => {
  const request = (...args: string[]) => crewRequest(ordinaryRequest(["spec", "execute alpha 1",
    "sha256:" + "a".repeat(64), "--", ...args], "/plugin"));
  expect(request("context", "status", "alpha").args).toEqual(["context", "execute", "alpha", "1"]);
  expect(() => request("context", "status", "other")).toThrow("assignment");
  const allowed = (...args: string[]) => handoffOperation(args, "alpha", "1");
  expect(allowed("phase", "note", "alpha", "1", "--file", "note.md")).toBeTrue();
  expect(allowed("claim", "release", "alpha", "1", "--continue")).toBeTrue();
  expect(allowed("session", "end")).toBeTrue();
  for (const args of [["phase", "tick", "alpha", "1"], ["claim", "take", "alpha", "1"],
    ["claim", "release", "alpha", "2"], ["phase", "note", "alpha", "1", "--clear"],
    ["merge-back", "beta"], ["pr", "merge", "alpha"], ["trees", "prune", "--auto"]])
    expect(allowed(...args)).toBeFalse();
});

test("a pre-upgrade held babysitter resumes the original group and reports only after the new turn settles", async () => {
  const f = nativeFixture();
  await f.host.refresh();
  const started = await f.host.launch({ cwd: f.lane, title: "alpha babysit A",
    brief: "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · PR group A · tree " + f.lane,
    args: ["babysit", "alpha", "A", "hold"] });
  expect(started.ok).toBeTrue();
  const original = worker(f.lane);
  original.reservation.target = { kind: "babysit", spec: "alpha", id: "A" };
  original.reservation.checkout = { branch: "feat/alpha-pr-a", head: "c".repeat(40), hold: true };
  f.handles.push(original);
  f.rootActions.push({ type: "commandExecution", id: "pr-wait", cwd: f.lane, source: "agent", command: "pr wait 32",
    status: "completed", processId: null, exitCode: 0 },
    { type: "agentMessage", id: "earlier", phase: "final_answer", text: "Which merge method?" });
  f.complete();
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("handed off");
  expect(await f.host.confirm(original)).toBeTrue();
  const sends: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    if (method !== "turn/start") return f.rpc.request(method, params);
    sends.push(String(params.threadId));
    f.followups.unshift({ id: "continued", status: "inProgress" });
    return ok({ turn: { id: "continued" } });
  }};
  const resume = () => deliverWorkerMessage(rpc, original, "Continue fixes under the hold", true, () => {});
  await expect(resume()).resolves.toContain("resumed turn continued");
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  await expect(resume()).rejects.toThrow("current turn");
  expect(sends).toEqual(["worker"]);
  const latest = f.followups[0]!;
  latest.status = "completed";
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  latest.actions = [{ type: "agentMessage", phase: "final_answer", id: "done", text: "Held for review" }];
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("Held for review");
  expect(await f.host.confirm(original)).toBeTrue();
  latest.actions.unshift({ type: "agentMessage", id: "later", phase: "commentary", text: "Checking the result" });
  await f.host.refresh();
  expect(await f.host.confirm(original)).toBeFalse();
  original.reservation.checkout.hold = false;
  await expect(resume()).rejects.toThrow("assignment changed");
  expect(sends).toEqual(["worker"]);
});

test("messages target the current turn or resume the same idle worker once, preserving other writers", async () => {
  const f = await assignedWorker();
  const writes: string[] = [];
  let conflict = true;
  let lost = false;
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    if (!["thread/resume", "turn/steer", "turn/start"].includes(method)) return f.rpc.request(method, params);
    writes.push(method);
    expect(params.threadId).toBe("worker");
    if (method === "thread/resume") {
      if (conflict) return { ok: false, reason: "already has an active writer" };
      f.history.unloaded = false;
      return ok({});
    }
    if (method === "turn/start") {
      f.followups.push({ id: "continued", status: "inProgress" });
      return ok({ turn: { id: "continued" } });
    }
    expect(params.expectedTurnId).toBe("continued");
    return lost ? { ok: false, reason: "disconnected" } : ok({ turnId: "continued" });
  }};
  const send = (resume: boolean) => deliverWorkerMessage(rpc, f.original, "Keep the edits", resume, () => {});
  await expect(send(false)).rejects.toThrow("No active turn");
  await expect(send(true)).rejects.toThrow("active writer");
  expect(writes).toEqual(["thread/resume"]);
  conflict = false;
  expect(await send(true)).toContain("resumed turn continued");
  await expect(send(true)).rejects.toThrow("current turn");
  expect(await send(false)).toContain("steered turn continued");
  lost = true;
  await expect(send(false)).rejects.toThrow("Delivery unconfirmed");
  f.history.wrong = true;
  await expect(send(false)).rejects.toThrow("assignment changed");
  expect(writes).toEqual(["thread/resume", "thread/resume", "turn/start", "turn/steer", "turn/steer"]);
});

test("an idle daemon can verify a settled Desktop follow-up but cannot claim a running turn has stopped", async () => {
  const f = await completedWorker();
  const input = desktopInput;
  f.followups.push({ id: "desktop", status: "completed", input });
  await f.host.refresh();
  expect(await f.host.confirm(f.original)).toBeTrue();
  const latest = f.followups[0]!;
  for (const change of [{ completedAtMs: null }, { name: "other" }, { namespace: "other" }, { output: "some tool output" }]) {
    latest.input = { ...input, ...change };
    expect(await f.host.confirm(f.original)).toBeFalse();
  }
  latest.input = input;
  latest.status = "interrupted";
  latest.completedAt = null;
  await f.host.refresh();
  expect(await f.host.confirm(f.original)).toBeFalse();
  expect(await f.host.stopped?.([f.original])).toEqual([]);
  latest.status = "completed";
  latest.completedAt = 3;
  f.followups.unshift({ id: "daemon-resume", status: "completed" });
  await f.host.refresh();
  expect(await f.host.confirm(f.original)).toBeTrue();
  f.history.wrong = true;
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
