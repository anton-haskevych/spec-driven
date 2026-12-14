import { test, expect } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { nativeCrew } from "../runtime/codex/native-crew";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";

export function nativeFixture() {
  const cwd = "/work/repo";
  const lane = "/work/trees/alpha-pr-a";
  const own = { source: LOCAL_CODEX, id: "controller" };
  let launched = false;
  let name: string | undefined;
  let input: unknown;
  let archived = false;
  let status = "inProgress";
  let turn = "original";
  const calls: string[] = [];
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push(method);
    const active = { type: "active", activeFlags: [] };
    const thread = { ...nativeThread("worker", lane).thread, name, turns: [],
      status: archived ? { type: "notLoaded" } : !launched || status === "completed" ? { type: "idle" } : active };
    const ok = (value: unknown) => ({ ok: true as const, value });
    const page = (...data: unknown[]) => ok({ data, nextCursor: null });
    switch (method) {
      case "thread/loaded/list": return launched && !archived ? page("controller", "worker") : page("controller");
      case "thread/start": return ok({ cwd: lane, thread });
      case "thread/read": return params.threadId === "worker" ? ok({ thread }) :
        ok({ thread: { ...nativeThread("controller", cwd).thread, status: active } });
      case "thread/name/set": name = String(params.name); return ok({});
      case "turn/start": input = params.input; launched = true; return ok({ turn: { id: turn, status } });
      case "thread/turns/list": return launched ? page({ id: turn, status }) : page();
      case "thread/items/list": return status === "completed" ?
        page({ turnId: turn, item: { type: "agentMessage", phase: "final_answer", text: "handed off", id: "answer" } }) :
        page({ turnId: turn, item: { type: "userMessage", content: input, id: "request" } });
      case "thread/list": return archived && params.archived && params.includedThreadIds ? page(thread) : page();
      case "thread/backgroundTerminals/list": return page();
      case "thread/archive": archived = true; return ok({});
      default: throw Error(method);
    }
  }};
  const handles: WorkerHandle[] = [];
  const host = nativeCrew({ own, cwd, root: "/plugin", revision: "sha256:" + "a".repeat(64), rpc, workers: () => handles });
  return { host, lane, calls, handles, rpc, own, complete() { status = "completed"; },
    replace() { turn = "new-turn"; }, input: () => JSON.stringify(input) };
}

test("a normal native worker receives the same project brief and only its recorded turn may close", async () => {
  const f = nativeFixture();
  await f.host.refresh();
  const result = await f.host.launch({ cwd: f.lane, title: "alpha execute 1", brief: "Merge back to feat/alpha.",
    args: ["execute", "alpha", "1"] });
  expect(result.ok).toBe(true);
  expect(f.input()).toContain("Merge back to feat/alpha.");
  expect(f.input()).not.toContain("GIT_ALLOW_PROTOCOL");
  f.handles.push({ session: { source: LOCAL_CODEX, id: "worker" }, turn: "original",
    reservation: { repository: "/work/repo/.git", source: LOCAL_CODEX, run: "run-alpha.md", generation: "g",
      slot: 1, launchKey: "a", revision: "sha256:" + "a".repeat(64), machine: "mac", user: "me",
      target: { kind: "execute", spec: "alpha", id: "1" }, cwd: f.lane } });
  await f.host.refresh();
  expect(await f.host.archive("codex-worker")).toBe(false);
  f.complete();
  await f.host.refresh();
  expect(f.host.lastTurn("codex-worker")).toBe("handed off");
  expect(await f.host.archive("codex-worker")).toBe(true);
  // A crash after archive but before the reservation write must not send twice.
  await f.host.refresh();
  expect(await f.host.archive("codex-worker")).toBe(true);
  expect(f.calls.filter(m => m === "thread/archive")).toHaveLength(1);
  await f.host.refresh();
  f.replace();
  expect(await f.host.archive("codex-worker")).toBe(false);
  expect(f.calls.filter(m => m === "thread/archive")).toHaveLength(1);
  await f.host.refresh();
  const jobs = f.host.agents();
  expect(jobs.ok && jobs.value[0]?.state).toBe("blocked");
});
