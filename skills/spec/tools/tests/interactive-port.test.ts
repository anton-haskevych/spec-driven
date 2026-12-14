import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { connectInteractivePort } from "../runtime/codex/interactive-port";
import { openCodexTerminal } from "../runtime/codex/interactive-terminal";
import { interactivePortFixture } from "./interactive-port-fixture";

const cwd = "/trees/John's project";
const own = { source: LOCAL_CODEX, id: "owner" };
const root = "/plugin cache/release";
const skill = root + "/skills/spec/SKILL.md";
const plan: Parameters<typeof openCodexTerminal>[2] = {
  kind: "thread-plan", start: { cwd }, name: "alpha resume 1",
  input: [{ type: "text", text: "a pinned request" }, { type: "skill", name: "spec", path: skill }],
  target: {
    mode: "resume", spec: "alpha", phase: "1", branch: "feat/alpha-pr-a", group: "A", cwd, commit: "a".repeat(40),
    installation: { source: LOCAL_CODEX, root, skill, revision: "sha256:" + "b".repeat(64), version: "2.0.0" },
  },
};

async function fixture() {
  const host = interactivePortFixture(cwd);
  const cancel = new AbortController();
  const port = await connectInteractivePort({ endpoint: host.endpoint, own, cancel: cancel.signal }, host.native);
  if (!port.ok) throw Error(port.reason);
  const state = { held: true, checkout: true };
  const verify = () => state.held ? { ok: true, value: true } as const : { ok: false, reason: "lease changed" } as const;
  const open = () => openCodexTerminal(port.value, "reservation", plan, verify, () => state.checkout);
  return { ...host, state, cancel, open, port: port.value, methods: () => host.calls.map(call => call.method) };
}

test("a single interactive turn uses only the verified checkout, name and exact planned inputs", async () => {
  const f = await fixture();
  expect(await f.open()).toEqual({ ok: true, value: true });
  expect((await f.open()).ok).toBeFalse();
  f.port.close();
  expect(f.events.closed).toBe(1);
  expect(f.calls).toEqual([
    { method: "thread/loaded/list", params: { limit: 100 } },
    { method: "thread/start", params: { cwd } },
    { method: "thread/name/set", params: { threadId: "fresh", name: plan.name } },
    { method: "thread/read", params: { threadId: "fresh", includeTurns: false } },
    { method: "turn/start", params: { threadId: "fresh", input: plan.input } },
  ]);
});

test("alternate home, changed endpoints and pre-cancellation refuse before connection", async () => {
  const { native, events, endpoint } = interactivePortFixture(cwd);
  expect((await connectInteractivePort({ endpoint: "/other.sock", own }, native)).ok).toBeFalse();
  expect((await connectInteractivePort({ endpoint, own, cancel: AbortSignal.abort() }, native)).ok).toBeFalse();
  native.env.CODEX_HOME = "/other";
  expect((await connectInteractivePort({ endpoint, own }, native)).ok).toBeFalse();
  expect(events.connections).toBe(0);
});

test("a stale loaded ID on a later page or uncertain discovery prevents naming or starting work", async () => {
  for (const second of [{ data: ["fresh"], nextCursor: null }, { data: [], nextCursor: "a" }, { data: ["old"], nextCursor: null }]) {
    const f = await fixture();
    f.replies.set("thread/loaded/list", { data: ["owner", "old"], nextCursor: "a" });
    f.events.after = () => { f.replies.set("thread/loaded/list", second); };
    expect((await f.open()).ok).toBeFalse();
    expect(f.calls[1]?.params).toEqual({ limit: 100, cursor: "a" });
    expect(f.methods()).not.toContain("thread/name/set");
    expect(f.methods()).not.toContain("turn/start");
  }
});

test("a missing initiating Codex session refuses before thread creation", async () => {
  const f = await fixture();
  f.replies.set("thread/loaded/list", { data: [], nextCursor: null });
  expect((await f.open()).ok).toBeFalse();
  expect(f.methods()).toEqual(["thread/loaded/list"]);
});

for (const method of ["thread/start", "thread/read"]) {
  test(method + " must identify the same new, idle, independent root in the selected checkout", async () => {
    for (const patch of [
      { id: "old" }, { id: own.id }, { id: " " }, { cwd: "/other" }, { parentThreadId: "parent" },
      { forkedFromId: "fork" }, { attachedToThreadId: "other" }, { threadSource: "subagent" }, { source: { subAgent: {} } },
      { ephemeral: true }, { turns: [{ id: "past" }] }, { status: { type: "active", activeFlags: [] } },
      ...(method === "thread/read" ? [{ name: "another" }, { id: "different" }] : []),
    ]) {
      const f = await fixture();
      f.replies.set(method, { cwd, thread: { ...f.thread, name: plan.name, ...patch } });
      expect((await f.open()).ok).toBeFalse();
      expect(f.methods()).not.toContain("turn/start");
      if (method === "thread/start") expect(f.methods()).not.toContain("thread/name/set");
    }
  });
}

test("an effective cwd mismatch or changed checkout, home, lease or cancellation prevents the turn", async () => {
  for (const event of ["effective", "checkout", "home", "lease", "cancel"]) {
    const f = await fixture();
    if (event === "effective") f.replies.set("thread/start", { cwd: "/other", thread: f.thread });
    f.events.after = method => {
      if (method !== "thread/read") return;
      if (event === "checkout") f.state.checkout = false;
      if (event === "home") f.native.env.CODEX_HOME = "/other";
      if (event === "lease") f.state.held = false;
      if (event === "cancel") f.cancel.abort();
    };
    expect((await f.open()).ok).toBeFalse();
    expect(f.methods()).not.toContain("turn/start");
  }
});

test("lost replies or malformed acknowledgement do not trigger another native attempt", async () => {
  for (const method of ["thread/start", "thread/name/set", "thread/read", "turn/start", "bad turn"]) {
    const f = await fixture();
    f.events.lose = method;
    if (method === "bad turn") f.replies.set("turn/start", { turn: { id: "", status: "inProgress" } });
    expect((await f.open()).ok).toBeFalse();
    const before = f.methods();
    expect((await f.open()).ok).toBeFalse();
    expect(f.methods()).toEqual(before);
    expect(before.filter(name => name === "thread/start")).toHaveLength(1);
  }
});
