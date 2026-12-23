import { expect } from "bun:test";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeCrew } from "../runtime/codex/native-crew";
import { bootstrapPin, type WorkerHandle } from "../crew/worker-ownership";
import { assignmentDigest } from "../runtime/codex/worker-start-native";
import type { CrewHost } from "../runtime/crew-host";
import { livenessOf } from "../runtime/liveness";
import { workerTitle } from "../crew/reservations-document";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";

// The verdict on one Codex worker, by its saved handle or by the thread of a row that outlived it.
export async function codexAnswer(host: Pick<CrewHost, "workers">, handle: WorkerHandle, reserved = true): Promise<string> {
  const title = workerTitle(handle.reservation.target);
  const [reading] = await host.workers!([{ id: "codex-" + handle.session.id, title, ...(reserved && { handle }) }]);
  const liveness = livenessOf(reading!.facts);
  return liveness.kind === "ended" ? liveness.proof : liveness.kind === "running" ? "running" : "? " + liveness.reason;
}

export function worker(cwd: string): WorkerHandle {
  return { session: { source: LOCAL_CODEX, id: "worker" }, turn: "original",
    reservation: { repository: "/work/repo/.git", source: LOCAL_CODEX, run: "run-alpha.md", generation: "g",
      slot: 1, launchKey: "a", revision: "sha256:" + "a".repeat(64), machine: "mac", user: "me",
      target: { kind: "execute", spec: "alpha", id: "1" }, cwd } };
}

export const ok = (value: unknown) => ({ ok: true as const, value });
const page = (...data: unknown[]) => ok({ data, nextCursor: null });

export function helperFixture(lane: string) {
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

export function nativeFixture() {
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

export async function completedWorker(status = "completed", finals = 1, helperFinals = 1) {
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

export async function assignedWorker() {
  const f = await completedWorker();
  const { reservation: r, session } = f.original;
  r.checkout = { branch: "feat/alpha-pr-a", head: "c".repeat(40), hold: false };
  r.checkout.bootstrap = bootstrapPin(r, session, assignmentDigest(JSON.parse(f.input())));
  return f;
}
