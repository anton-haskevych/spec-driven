import { expect } from "bun:test";
import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";
import { readReservations } from "../crew/machine-participants";
import { pickupFor } from "../crew/pickup";
import { nativeCrew } from "../runtime/codex/native-crew";
import { withSessionHost } from "../runtime/crew-host";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { withWorkspaceLease } from "../workspaces/coordination";
import { crewDepsOn } from "./crew-fake-deps";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { WorkerInput } from "../runtime/codex/worker-start-native";
import { nativeThread } from "./codex-fixture";
import { asyncStubRunner } from "./stub-runner";

interface SocketHooks {
  beforeReply?(method: string, params: Record<string, unknown>): Promise<void> | undefined;
  created?(cwd: string): void;
  outside?: Map<string, ReturnType<typeof nativeThread>>;
  native?(method: string, params: Record<string, unknown>): object | undefined;
  archived?(id: string): void;
}

export function joinedSocket(path: string, cwd: string, assets: CandidateAssets) {
  const socketPath = join(path, "joined.sock");
  const daemon = { socketPath, status: "running", cliVersion: "0.177.3", appServerVersion: "0.177.3" };
  const runner = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]);
  const skills = ["spec", "spec-oversee-crew", "spec-status"].map(key => ({
    type: "skill", name: "spec-driven:" + key, path: join(assets.root, "skills", key, "SKILL.md"),
  }));
  const state = socketState(skills[0]!);
  const hooks: SocketHooks = {};
  const previous = new Map<string, typeof state>();
  const calls: string[] = [];
  const historyReads: string[] = [];
  const unexpected: string[] = [];
  const frames: string[] = [];
  type Peer = { send(frame: string): unknown };
  const connected = new Set<Peer>();
  let launch = new Set<Peer>();
  let creator: Peer | undefined;
  const creators = new Set<Peer>();
  function event(method: string, item: object) {
    const frame = JSON.stringify({ method, params: { threadId: state.workerId, turnId: state.turn, item } });
    if (creator && connected.has(creator)) creator.send(frame);
  }
  const retained: boolean[] = [];
  const emptyReads: string[] = [];
  const reply = responses(cwd, { skills, state, previous, hooks }, assets);
  const server = Bun.serve({ unix: socketPath,
    fetch(req, server) { return server.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
    websocket: { close(ws) { connected.delete(ws); }, async message(ws, frame) {
      const { method, id, params } = JSON.parse(String(frame));
      calls.push(method);
      if (method === "thread/turns/list" || method === "thread/items/list" || (method === "thread/read" && params.includeTurns))
        historyReads.push(params.threadId);
      if (method === "initialized") connected.add(ws);
      // Two launches can run side by side, each on its own connection.
      if (method === "thread/start") { creator = ws; launch = new Set([ws]); creators.add(ws); }
      if (method === "turn/start" && !creators.has(ws)) throw Error("changed worker creator");
      if (method === "thread/archive") retained.push([...launch].some(c => connected.has(c)));
      if (params?.threadId === state.workerId && !state.input && state.worker) {
        if (method === "thread/read" && params.includeTurns) emptyReads.push(state.name ?? "unnamed");
        if (method === "thread/turns/list") {
          ws.send(JSON.stringify({ id, error: { code: -32600, message: "history unavailable" } }));
          return;
        }
      }
      if (method === "turn/start") frames.push(String(frame));
      if (method === "thread/backgroundTerminals/list" && state.unloaded && params.threadId === state.workerId) {
        ws.send(JSON.stringify({ id, error: { code: -32600, message: "thread not found" } }));
        return;
      }
      const extra = method === "thread/read" ? hooks.outside?.get(params.threadId) : undefined;
      const result = extra ?? hooks.native?.(method, params ?? {}) ?? reply(method, params);
      if (hooks.outside && method === "thread/loaded/list" && result && "data" in result && Array.isArray(result.data))
        result.data.push(...hooks.outside.keys());
      if (result === undefined) unexpected.push(method);
      if ((method === "thread/archive" && state.loseArchive) || (method === "turn/start" && state.lose)) { ws.close(); return; }
      if (id === undefined) return;
      await hooks.beforeReply?.(method, params ?? {});
      ws.send(JSON.stringify({ id, result: result ?? null }));
    } },
  });
  return { hooks, event, previous, skills, runner, state, daemon, calls, historyReads, frames, unexpected, retained, emptyReads, stop: () => server.stop(true) };
}

type Skill = { type: string; name: string; path: string };

function socketState(skill: Skill) {
  return { request: "oversee-crew alpha", skill, incomplete: false, ordinary: "",
    unloaded: false, resumed: false, workerId: "worker", turn: "assigned", controllerTurn: "turn", status: "inProgress", report: "", actions: [] as object[], terminals: [] as object[],
    lose: false, loseArchive: false, archived: false, changed: false, waiting: false, worker: "", name: null as string | null, input: undefined as WorkerInput | undefined };
}

type State = ReturnType<typeof socketState>;

function responses(cwd: string, { skills, state, previous, hooks }: {
  skills: Skill[]; state: State; previous: Map<string, State>; hooks: SocketHooks;
}, assets: CandidateAssets) {
  function controller(method: string) {
    const { request, skill } = state;
    const message = { id: "first", type: "userMessage", content: [{ type: "text", text: request }, skill] };
    const turns = [{ id: state.controllerTurn, status: "inProgress", items: [message] }];
    if (method === "thread/turns/list") return { data: turns.toReversed(), nextCursor: null };
    if (method === "thread/read") return { thread: { ...nativeThread("controller", cwd).thread, ephemeral: false,
      status: { type: "active", activeFlags: [] }, turns } };
  }
  return function reply(method: string, params: { threadId: string; turnId?: string; name: string; cwd: string; cwds: string[]; cursor?: string; limit?: number; input: WorkerInput }) {
    const id = "spec-driven@trial";
    if (method === "initialize") return { codexHome: join(homedir(), ".codex") };
    if (method === "initialized") return null;
    if (method === "thread/loaded/list") return { data: ["controller", ...(state.worker && !state.archived && !state.unloaded ? [state.workerId] : [])],
      nextCursor: state.incomplete ? "" : null };
    if (method === "plugin/installed" || method === "skills/list") {
      const roots = [{ name: "trial", id, root: assets.root }];
      if (state.ordinary) roots.unshift({ name: "ordinary", id: "spec-driven@ordinary", root: state.ordinary });
      if (method === "plugin/installed") return { marketplaceLoadErrors: [], marketplaces: roots.map(({ name, id }) =>
        ({ name, plugins: [{ id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
          disabledReason: null, localVersion: assets.version }] })) };
      return { data: [{ cwd: params.cwds[0], errors: [], skills: roots.flatMap(({ id, root }) =>
        skills.map(skill => ({ ...skill, path: skill.path.replace(assets.root, root), pluginId: id, enabled: true }))) }] };
    }
    if (params.threadId === "controller") return controller(method);
    if (method === "thread/list" && "ancestorThreadId" in params) return { data: [], nextCursor: null };
    const root = method === "thread/list" || method === "thread/start" || params.threadId === state.workerId ? state : previous.get(params.threadId);
    if (!root) return;
    if (method === "thread/start") { root.worker = params.cwd; hooks.created?.(params.cwd); }
    else if (method !== "thread/list" && params.threadId !== root.workerId) return;
    const turn = { id: root.turn, status: root.status };
    const status = root.archived || root.unloaded ? { type: "notLoaded" } : root.input && root.status === "inProgress" ? { type: "active", activeFlags: root.waiting ? ["waitingOnUserInput"] : [] } : { type: "idle" };
    const thread = { ...nativeThread(root.workerId, root.worker).thread, ephemeral: false, status, name: root.name,
      createdAt: 1794225500, historyMode: "paginated", sessionId: root.workerId,
      turns: root.input ? [turn] : [] };
    switch (method) {
      case "thread/archive": root.archived = true; hooks.archived?.(params.threadId); return {};
      case "thread/list": return { data: ("archived" in params && params.archived === root.archived) ? [thread] : [], nextCursor: null };
      case "thread/start": return { thread, cwd: root.worker, model: "fixture-model", reasoningEffort: "high",
        approvalPolicy: "on-request", sandbox: { type: "readOnly" } };
      case "thread/name/set": root.name = params.name; return {};
      case "thread/read": return { thread };
      case "turn/start": root.input = params.input; return { turn };
      case "thread/turns/list": return { data: root.resumed ?
        [{ id: "continued", status: root.status }, { id: root.turn, status: "interrupted" }] : thread.turns, nextCursor: null };
      case "thread/items/list": {
        if (root.resumed && params.turnId === root.turn)
          return { data: [{ turnId: root.turn, item: { id: "original", type: "userMessage", content: root.input } }], nextCursor: null };
        const items = [
          ...(root.report ? [{ id: "report", type: "agentMessage", phase: "final_answer", text: root.report }] : []),
          ...root.actions, { id: "input", type: "userMessage", content: root.resumed ? [{ type: "text", text: "Resume the assigned phase" }] : root.changed ? [] : root.input },
        ];
        const offset = Number(params.cursor ?? 0);
        const end = offset + (params.limit ?? items.length);
        return { data: items.slice(offset, end).map(item => ({ turnId: root.resumed ? "continued" : turn.id, item })),
          nextCursor: end < items.length ? String(end) : null };
      }
      case "thread/backgroundTerminals/list": return root.archived ? undefined : { data: root.terminals, nextCursor: null };
    }
  }
}

export async function refusedContext(state: State, runner: Runner) {
  const cwd = state.worker;
  const common = gitCommonDir(gitAt(cwd, runner));
  const row = common.ok && readReservations(common.value)?.find(r => r.state === "owned" && r.handle.session.id === state.workerId);
  if (!row || row.state !== "owned") throw Error("missing assignment");
  const { handle } = row;
  const { revision, machine } = handle.reservation;
  const deps = crewDepsOn(runner, { env: { CODEX_THREAD_ID: state.workerId },
    machine: { automatic: true, host: machine, directory: () => { throw Error("unexpected capacity read"); } } });
  const host = nativeCrew({ own: handle.session, cwd, revision,
    rpc: { close() {}, async request() { throw Error("unexpected RPC"); } } });
  const args = ["context", "execute", "alpha", "1"];
  const held = await withWorkspaceLease(cwd, runner, async () => {
    const run = () => dispatchLegacy(cwd, args, runner, async () => { throw Error("dispatched"); }, { refusal: "none", binding: pickupFor(cwd, args, deps, handle) });
    await expect(withSessionHost(host, run)).rejects.toThrow("worker pickup refused before dispatch");
    return { ok: true, value: true };
  });
  expect(held.ok).toBeTrue();
  state.status = "completed";
  state.actions = [{ type: "commandExecution", source: "agent", command: "pwd && bun ./codex.ts ...",
    processId: null, cwd, id: "refused", exitCode: 1, status: "failed" }];
}

export function selectWorker(socket: ReturnType<typeof joinedSocket>, id: string) {
  const next = socket.previous.get(id)!;
  socket.previous.set(socket.state.workerId, { ...socket.state });
  socket.previous.delete(id);
  Object.assign(socket.state, next);
}

export function rotateWorker(socket: ReturnType<typeof joinedSocket>, id: string) {
  socket.previous.set(socket.state.workerId, { ...socket.state });
  Object.assign(socket.state, { workerId: id, resumed: false, turn: id + "-turn", worker: "", input: undefined,
    report: "", status: "inProgress", actions: [], unloaded: false, name: null, archived: false });
}

export function heldPullRequest(headRefName: string, headRefOid: string) {
  return JSON.stringify([{ number: 123, headRefName, headRefOid, isDraft: false,
    labels: [{ name: "hold-for-review" }], statusCheckRollup: [{ name: "test", conclusion: "SUCCESS", status: "COMPLETED" }] }]);
}

export function assignedPackage(input: WorkerInput | undefined, selected: CandidateAssets, request: string) {
  if (!input) throw Error("Missing first worker turn");
  const [message, skill] = input;
  const path = /^Assigned skill: (.+)$/m.exec(message.text)?.[1];
  const revision = /^Expected package revision: (.+)$/m.exec(message.text)?.[1];
  if (!path || !revision) throw Error("Missing assigned package in worker text");
  expect(path).toBe(join(selected.root, "skills/spec/SKILL.md"));
  expect(skill).toEqual({ type: "skill", name: "spec", path });
  expect(revision).toBe(selected.revision);
  expect(message.text).toContain("\nRequest: " + request + "\n");
  return { root: join(path, "../../.."), revision };
}
