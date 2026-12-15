import { directChild, helperEvents } from "./crew-review-fixture";
import { nativeThread } from "./codex-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import type { WorkerHistory } from "../runtime/codex/worker-activity";
import { helperReports, WorkerGroupCoverage } from "./support/runtime/codex/worker-group-coverage";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { commandKind, workerShell } from "./support/runtime/codex/worker-group-command";
import { drainedCommands, witnessCommand, witnessedLeader, witnessedStep, type GroupScope } from "./support/runtime/codex/worker-group-proof";
import { workerRoster } from "../workspaces/worker-roster";
import { WorkerCommands } from "./support/runtime/codex/worker-live";
import { processId } from "./support/runtime/codex/worker-groups";
import { createTree, type Tree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("group-witness-"); });
afterEach(() => tree.cleanup());

async function fixture() {
  const handle = await lifecycleFixture(tree).owned();
  const marker = tree.write("dispatch", "dispatch");
  tree.write("dispatch.worker", "worker");
  const state = { current: true, parent: "parent", live: 0, survivor: 0, unknown: false, effects: 0 };
  const scope: GroupScope = { handle, marker, reports: "verified", root: "/plugin", current: () => state.current, groups: {
    pid: 170, parent: () => state.parent,
    leader: pid => pid === state.live ? { pid, group: pid, parent: "parent", executable: process.execPath, start: pid + ".0001" } : undefined,
    members: pid => state.unknown ? undefined : pid === state.survivor || pid === state.live ? "present" : "empty",
  } };
  const { spec, id } = handle.reservation.target;
  const actions: Record<string, unknown>[] = [];
  async function invoke(args: string[]) {
    state.live = ++scope.groups.pid;
    const item = { type: "commandExecution", command: workerShell(handle, scope.root, args, false),
      cwd: handle.reservation.cwd, id: "exec-" + state.live, status: "inProgress", exitCode: null,
      processId: null, source: "unifiedExecStartup" };
    actions.unshift(item);
    const call = witnessedStep(scope, { args, legacy: false }, actions, async () => {
      state.effects++;
      return { ok: true as const, value: "done" };
    });
    expect(state.effects).toBe(actions.filter(row => row.type === "commandExecution").length - 1);
    expect(witnessCommand(scope, actions)).toBeTrue();
    const result = await call;
    if (!result.ok) throw Error("no receipt");
    expect(witnessedLeader(scope, item)).toBeTrue();
    expect(witnessedLeader(scope, { ...item, id: "different" })).toBeFalse();
    Object.assign(item, { status: "completed", exitCode: 0, aggregatedOutput: result.value });
    state.live = 0;
    expect(witnessedLeader(scope, { ...item, status: "inProgress", exitCode: null })).toBeFalse();
  }
  const commands = [[], ["worker", "test", spec, id], ["worker", "commit", spec, id, "example.ts", "example.test.ts", "0", "nothing"],
    ["phase", "tick", spec, id, "1.1"], ["phase", "note", spec, id, "Finished work."], ["handoff", spec, id]];
  return { state, commands, scope, actions, invoke };
}

test("only the exact worker entry and structured operation can get a live observation", async () => {
  const { scope, commands } = await fixture();
  for (const args of commands) expect(commandKind(scope.handle, args)).toBeTruthy();
  const { spec, id } = scope.handle.reservation.target;
  for (const args of [["worker", "test", spec, id, "--watch"], ["phase", "note", spec, id, "$(echo injected)"],
    ["worker", "commit", spec, id, "../x.ts", "../x.test.ts"], ["handoff", spec, id, "extra"], ["git", "status"]])
    expect(workerShell(scope.handle, scope.root, args, false)).toBeUndefined();
  for (const id of [null, -1, 0, 1, 1.5, 2 ** 31, "512"]) expect(processId(id)).toBeFalse();
});

test("creator events bind a single live command to its exact root, turn and terminal", async () => {
  const { scope: { handle } } = await fixture();
  const threadId = handle.session.id;
  const item = { type: "commandExecution", id: "exec-test", cwd: handle.reservation.cwd, processId: "512",
    source: "unifiedExecStartup", command: "command", startedAtMs: 3, status: "inProgress", exitCode: null, aggregatedOutput: null };
  const start = { method: "item/started", params: { threadId, turnId: handle.turn, item, startedAtMs: 3 } };
  const end = { method: "item/completed", params: { ...start.params, item: { ...item, status: "completed", exitCode: 0 } } };
  const wire = new WorkerCommands();
  wire.observe(start, "unrelated");
  expect(wire.actions(handle, [])).toEqual([]);
  wire.observe(start, threadId);
  expect(wire.actions(handle, [])).toEqual([item]);
  expect(wire.actions(handle, [item])).toEqual([item]);
  expect(wire.actions({ ...handle, turn: "later" }, [])).toBeUndefined();
  expect(wire.actions(handle, [{ ...item, processId: "513" }])).toBeUndefined();
  wire.observe(end, threadId);
  expect(wire.actions(handle, [])).toEqual([]);
  for (const fault of ["disconnect", "overlap", "terminal"]) {
    const lost = new WorkerCommands();
    lost.observe(start, threadId);
    if (fault === "disconnect") lost.disconnect();
    else lost.observe(fault === "overlap" ? start : { ...end, params: { ...end.params,
      item: { ...end.params.item, processId: "513" } } }, threadId);
    expect(lost.actions(handle, [item])).toBeUndefined();
  }
});

test("the worker can request a witness before a live command appears in persisted history", async () => {
  const { scope, state } = await fixture();
  state.live = scope.groups.pid;
  const item = { type: "commandExecution", id: "exec-first", status: "inProgress", source: "unifiedExecStartup",
    cwd: scope.handle.reservation.cwd, processId: "401", exitCode: null, command: workerShell(scope.handle, scope.root, [], false) };
  const step = witnessedStep(scope, { args: [], legacy: false }, [], async () => {
    state.effects++;
    return { ok: true, value: "ok" };
  });
  expect(witnessCommand(scope, [])).toBeFalse();
  expect(witnessCommand(scope, [{ ...item, command: "other" }])).toBeFalse();
  expect(witnessCommand(scope, [item, item])).toBeFalse();
  expect(state.effects).toBe(0);
  expect(witnessCommand(scope, [item])).toBeTrue();
  expect((await step).ok).toBeTrue();
  expect(state.effects).toBe(1);
});

test("a restart requires the exact sampled history and all groups empty", async () => {
  const { state, commands, scope, actions, invoke } = await fixture();
  for (const command of commands) await invoke(command);
  const verify = (rows = actions) => drainedCommands(scope, rows);
  expect(verify()).toHaveProperty("digest");
  state.survivor = 172;
  expect(verify()).toBe("present");
  state.survivor = 0;
  state.unknown = true;
  expect(verify()).toBeUndefined();
  state.unknown = false;
  state.parent = "restarted";
  expect(verify()).toBeUndefined();
  state.parent = "parent";
  expect(verify(actions.slice(1))).toBeUndefined();
  expect(verify([actions[0]!, ...actions])).toBeUndefined();
  for (const change of [{ aggregatedOutput: actions[1]!.aggregatedOutput }, { source: "userShell" }, { processId: "other" },
    { command: String(actions[0]!.command) + " &" }, { id: "other" }, { status: "failed" }, { exitCode: 1 }])
    expect(verify([{ ...actions[0], ...change }, ...actions.slice(1)])).toBeUndefined();
  expect(drainedCommands({ ...scope, reports: "other" }, actions)).toBeUndefined();
  state.current = false;
  expect(verify()).toBeUndefined();
  state.current = true;
  const path = join(tree.root, readdirSync(tree.root).find(n => n.startsWith("dispatch.group."))!);
  writeFileSync(path + ".replacement", readFileSync(path));
  renameSync(path + ".replacement", path);
  expect(verify()).toBeUndefined();
});

test("helper reports, all archived identities and the fresh roster must agree across acknowledgement", async () => {
  const { actions, scope, commands, invoke, state } = await fixture();
  const { handle } = scope;
  const { session, reservation: { cwd } } = handle;
  const ids = ["recon", "architecture", "api", "tests"];
  const agents = ids.map(id => ({ type: "collabAgentToolCall", tool: "spawnAgent", status: "completed",
    senderThreadId: session.id, receiverThreadIds: [id], agentsStates: {} }));
  const host = recordedHelpers(session.id, cwd, ids);
  const signal = new AbortController().signal;
  for (const args of commands.slice(0, -1)) await invoke(args);
  actions.push(...agents);
  const reports = await helperReports(handle, actions, host.read, { archived: false, signal });
  if (!reports) throw Error("missing reports");
  scope.reports = reports.digest;
  await invoke(commands.at(-1)!);
  const coverage = new WorkerGroupCoverage(scope);
  const check = () => coverage.inspect(actions, host.read, signal, coverage.archived());
  const local = [runtimeSession(session, { cwd }), ...ids.map(id => runtimeSession({ ...session, id }, { cwd, parent: session }))];
  expect(await check()).toBeTruthy();
  expect(coverage.roster(handle, local, [cwd], false)).toBeTrue();
  expect(coverage.roster(handle, local.slice(1), [cwd], false)).toBeFalse();
  expect(coverage.roster(handle, local.slice(0, -1), [cwd], false)).toBeFalse();
  host.data.extraAction = true;
  expect(await check()).toBeUndefined();
  host.data.extraAction = false;
  coverage.acknowledge();
  host.data.archived = true;
  expect(await check()).toBeTruthy();
  expect(coverage.roster(handle, local, [cwd], true)).toBeFalse();
  expect(coverage.roster(handle, [], [cwd], true)).toBeTrue();
  host.data.omit = true;
  expect(await check()).toBeUndefined();
  host.data.omit = false;
  host.data.changed = true;
  expect(await check()).toBeUndefined();
  host.data.changed = false;
  state.survivor = 173;
  expect(await check()).toBe("present");
});

test("paired native activity binds four independent tool-free reports to the original worker turn", async () => {
  const { actions, scope, commands, invoke } = await fixture();
  const { handle } = scope;
  const ids = ["recon", "architecture", "quality", "tests"];
  const host = recordedHelpers(handle.session.id, handle.reservation.cwd, ids, handle.turn);
  await invoke(commands[0]!);
  const events = helperEvents(handle.session.id, ids);
  const proof = (rows: Record<string, unknown>[]) => helperReports(handle, [...rows, ...actions], host.read,
    { signal: AbortSignal.timeout(5000), archived: host.data.archived });
  const reports = await proof(events);
  expect(reports?.ids).toEqual([...ids].sort());
  expect(await proof(events.slice(0, -1))).toBeUndefined();
  expect(await proof([...events, events[1]!])).toBeUndefined();
  expect(await proof(events.toReversed())).toBeUndefined();
  host.data.parent = "different";
  expect(await proof(events)).toBeUndefined();
  host.data.parent = handle.turn;
  host.data.extraAction = true;
  expect(await proof(events)).toBeUndefined();
  host.data.extraAction = false;
  host.data.unloaded = true;
  const unloaded = await proof(events);
  expect(unloaded?.digest).toBe(reports?.digest);
  expect(unloaded?.unloaded).toEqual([...ids].sort());
  const { session, reservation: { cwd } } = handle;
  const helpers = ids.map(id => ({ ...session, id, unloaded: true }));
  const root = runtimeSession(session, { cwd, status: "busy" });
  const roster = (...sessions: typeof root[]) => workerRoster(cwd, session, { sessions, coverage: [{ state: "complete", source: session.source }] }, helpers);
  expect(roster(root)).toBeTrue();
  expect(roster()).toBeFalse();
  expect(roster(root, runtimeSession(helpers[0]!, { cwd, parent: session }))).toBeFalse();
  host.data.extraAction = true;
  expect(await proof(events)).toBeUndefined();
  host.data.extraAction = false;
  host.data.late = true;
  expect(await proof(events)).toBeUndefined();
  host.data.late = false;
  host.data.foreign = true;
  expect(await proof(events)).toBeUndefined();
  host.data.foreign = false;
  host.data.archived = true;
  expect(await proof(events)).toEqual(reports);
  host.data.changed = true;
  expect((await proof(events))?.digest).not.toBe(reports?.digest);
});

function recordedHelpers(root: string, cwd: string, ids: string[], parent?: string) {
  const data = { parent, archived: false, changed: false, extraAction: false, omit: false, unloaded: false, late: false, foreign: false };
  const child = (id: string) => ({ ...(parent ? directChild(id, root, cwd) : nativeThread(id, cwd, root).thread), ephemeral: false,
    sessionId: data.foreign ? "foreign" : data.unloaded ? id : root, updatedAt: data.late ? 4 : 3,
    createdAt: 1, status: { type: data.archived || data.unloaded ? "notLoaded" : "idle" } });
  const page = (data: object[]) => ({ ok: true, value: { data, nextCursor: null } } as const);
  const read: WorkerHistory = async call => {
    if (call.method === "thread/list") return page(call.archived === data.archived ? ids.slice(+data.omit).map(id => parent
      ? { ...child(id), threadSource: null, forkedFromId: null, sessionId: id } : child(id)) : []);
    if (call.method === "thread/read") return { ok: true, value: { thread: child(call.threadId) } };
    if (call.method === "thread/turns/list") return page([{ id: "work", rootTurnId: data.parent, status: "completed", completedAt: 3 }]);
    if (call.method === "thread/items/list") return page([
      { type: "agentMessage", phase: "final_answer", text: data.changed ? "different" : "done", id: "answer" },
      ...(data.extraAction ? [{ type: "commandExecution", id: "command" }] : []),
      parent ? { type: "reasoning", id: "reasoning" } : { type: "userMessage", content: [{ type: "text", text: "review" }], id: "input" },
    ].map(item => ({ turnId: "work", item })));
    expect(data.archived || data.unloaded).toBeFalse();
    return page([]);
  };
  return { data, read };
}
