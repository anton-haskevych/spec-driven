import { test, expect } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { nativeCrew } from "../runtime/codex/native-crew";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";

function nativeFixture() {
  const cwd = "/work/repo";
  const lane = "/work/trees/alpha-pr-a";
  const own = { source: LOCAL_CODEX, id: "controller" };
  let launched = false;
  let name: string | undefined;
  let input: unknown;
  const history = { unloaded: false, wrong: false, changedRoot: false, active: false, terminal: false, missing: false };
  const helpers = Array.from({ length: 5 }, (_, i) => ({ ...nativeThread("helper" + i, lane, "worker").thread, sessionId: "worker",
    parentThreadId: "worker", status: { type: i < 2 ? "notLoaded" : "idle" } }));
  let status = "inProgress";
  let turn = "original";
  const calls: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push(method);
    const active = { type: "active", activeFlags: [] };
    const thread = { ...nativeThread(history.changedRoot ? "other" : "worker", lane).thread, name, turns: [],
      status: history.unloaded ? { type: "notLoaded" } : !launched || status === "completed" ? { type: "idle" } : active };
    const ok = (value: unknown) => ({ ok: true as const, value });
    const page = (...data: unknown[]) => ok({ data, nextCursor: null });
    const helper = helpers.find(h => h.id === params.threadId);
    if (helper && method === "thread/read") return ok({ thread: helper });
    if (helper && method === "thread/turns/list") return page({ id: "help", status: "completed" });
    if (helper && method === "thread/items/list") return history.missing ? page() :
      page({ turnId: "help", item: { type: "agentMessage", phase: "final_answer", id: "done", text: "finished" } });
    const request = { turnId: turn, item: { type: "userMessage", content: history.wrong ? JSON.parse(JSON.stringify(input).replace("execute alpha 1", "execute beta 1")) : input, id: "request" } };
    switch (method) {
      case "thread/loaded/list": return launched && !history.unloaded ? page("controller", "worker") : page("controller");
      case "thread/start": return ok({ cwd: lane, thread });
      case "thread/read": return params.threadId === "worker" ? ok({ thread }) :
        ok({ thread: { ...nativeThread("controller", cwd).thread, status: active } });
      case "thread/name/set": name = String(params.name); return ok({});
      case "turn/start": input = params.input; launched = true; return ok({ turn: { id: turn, status } });
      case "thread/turns/list": return launched ? page({ id: turn, status }) : page();
      case "thread/items/list": {
        if (status !== "completed" || params.cursor) return page(request);
        const items = [
          { type: "agentMessage", phase: "final_answer", text: "handed off", id: "answer" },
          ...helpers.map(h => ({ type: "subAgentActivity", kind: "completed", agentThreadId: h.id, id: h.id })),
          { type: "commandExecution", cwd: lane, source: "agent", command: "bun check", processId: null,
            status: "completed", exitCode: 0, id: "check" },
          ...Array.from({ length: 4 }, (_, i) => ({ type: "userMessage", content: [{ type: "text", text: "Correction" }], id: "note" + i })),
        ];
        return ok({ data: items.map(item => ({ turnId: turn, item })), nextCursor: "first" });
      }
      case "thread/list": return params.archived ? page() :
        page(...helpers.map((h, i) => history.active && i === 3 ? { ...h, status: { type: "active" } } : h));
      case "thread/backgroundTerminals/list":
        if (history.terminal && helper?.id === "helper4") return page({ processId: "123" });
        if (history.unloaded && (!helper || helper.status.type === "notLoaded")) return { ok: false, reason: "thread not found" };
        return page();
      default: throw Error(method);
    }
  }};
  const handles: WorkerHandle[] = [];
  const host = nativeCrew({ own, cwd, root: "/plugin", revision: "sha256:" + "a".repeat(64), rpc, workers: () => handles });
  return { history, host, lane, calls, handles, rpc, own, complete() { status = "completed"; },
    replace() { turn = "new-turn"; }, input: () => JSON.stringify(input) };
}

test("a normal native worker receives the same project brief and only its recorded turn may close", async () => {
  const f = nativeFixture();
  await f.host.refresh();
  const result = await f.host.launch({ cwd: f.lane, title: "alpha execute 1", brief: "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · phase 1 · tree " + f.lane + "\nMerge back to feat/alpha.",
    args: ["execute", "alpha", "1"] });
  expect(result.ok).toBe(true);
  expect(f.input()).toContain("Merge back to feat/alpha.");
  expect(f.input()).not.toContain("GIT_ALLOW_PROTOCOL");
  f.handles.push({ session: { source: LOCAL_CODEX, id: "worker" }, turn: "original",
    reservation: { repository: "/work/repo/.git", source: LOCAL_CODEX, run: "run-alpha.md", generation: "g",
      slot: 1, launchKey: "a", revision: "sha256:" + "a".repeat(64), machine: "mac", user: "me",
      target: { kind: "execute", spec: "alpha", id: "1" }, cwd: f.lane } });
  await f.host.refresh();
  expect(await f.host.confirm(f.handles[0]!)).toBe(false);
  f.complete();
  f.history.unloaded = true;
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("handed off");
  expect(await f.host.confirm(f.handles[0]!)).toBe(true);
  for (const key of ["active", "terminal", "missing", "wrong", "changedRoot"] as const) {
    f.history[key] = true;
    expect(await f.host.confirm(f.handles[0]!), key).toBeFalse();
    f.history[key] = false;
  }
  f.replace();
  expect(await f.host.confirm(f.handles[0]!)).toBeFalse();
  expect(f.calls).not.toContain("thread/archive");
  expect(f.calls.filter(m => m === "turn/start")).toHaveLength(1);
  await f.host.refresh();
  const jobs = f.host.agents();
  expect(jobs.ok && jobs.value[0]?.state).toBe("blocked");
});
