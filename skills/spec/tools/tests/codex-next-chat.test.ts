import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { nextChat } from "../runtime/codex/next-chat";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import type { StartIdentity, StartRequest } from "../runtime/worker-host";
import { createTree, type Tree } from "./tree";

// Codex as the trial saw it: Desktop and the daemon have servers of their own, one list of threads, one queue and one log per thread.

const RIGHTS = { approvalPolicy: "on-request", approvalsReviewer: "user", permissions: ":danger-full-access" };
const request: StartRequest = { cwd: "/crm", title: "alpha oversee-crew 2", prompt: "oversee-crew alpha", skill: "/p/skills/spec/SKILL.md", permissions: JSON.stringify(RIGHTS) };
const LINK = "codex://threads/next";

let tree: Tree;
beforeEach(() => (tree = createTree("next-chat-")));
afterEach(() => tree.cleanup());

interface World { livesIn: "desktop" | "daemon" | "elsewhere"; opens?: "at once" | "never" | "fails"; stores?: object; queue?: "refuses" | "no answer"; takesBack?: boolean; ownServer?: string }

function codex({ livesIn, opens = "at once", stores = { approval_policy: "on-request", approvals_reviewer: "user", permission_profile: { type: "disabled" } }, queue = undefined, takesBack = true, ownServer }: World) {
  const path = join(tree.root, "log.jsonl"), did: string[] = [], state = { queued: [] as { id: string; clientUserMessageId: unknown }[], input: undefined as unknown, name: null as unknown, loadedBy: "" };
  const thread = (id: unknown) => ({ id, sessionId: id, cwd: "/crm", updatedAt: 1794225600, createdAt: 1794225600, ephemeral: false, historyMode: "paginated", source: "vscode", threadSource: null, parentThreadId: null, forkedFromId: null, turns: [], path });
  const status = (id: unknown, server: string) => id === "old" ? livesIn === "daemon" ? "active" : "notLoaded" : state.loadedBy === server ? state.input ? "active" : "idle" : "notLoaded";
  const server = (name: string): ProbeRpc => ({ close() { did.push(`${name} closes`); }, async request(method, params) {
    const ok = (value: unknown) => ({ ok: true as const, value }), id = params.threadId;
    if (!method.endsWith("/read") && !method.endsWith("/list")) did.push(`${name}: ${method}`);
    switch (method) {
      case "thread/start": state.loadedBy = name; return ok({ cwd: params.cwd, thread: { ...thread("next"), name: null, status: { type: "idle" } } });
      case "thread/read": { const type = status(id, name); return ok({ thread: { ...thread(id), name: id === "old" ? "old chat" : state.name, status: type === "active" ? { type, activeFlags: [] } : { type } } }); }
      case "thread/name/set": state.name = params.name; return ok({});
      case "thread/settings/update": tree.write("log.jsonl", JSON.stringify({ type: "event_msg", payload: { type: "thread_settings_applied", thread_settings: stores } }) + "\n"); return ok({});
      case "thread/queue/add":
        if (queue === "refuses") return { ok: false, reason: "Codex RPC error -32601" };
        state.queued.push({ id: "q1", clientUserMessageId: params.clientUserMessageId });
        state.input = params.input;
        return queue === "no answer" ? { ok: false, reason: "Codex RPC timed out" } : ok({ queuedSubmission: { id: "q1" } });
      case "thread/queue/list": return ok({ data: state.queued, nextCursor: null });
      case "thread/queue/delete": if (takesBack) state.queued = []; return ok({ deleted: takesBack });
      case "turn/start": state.input = params.input; did.push(`rights: ${JSON.stringify(stores)}`); state.queued = []; ran = true; return ok({ turn: { id: "turn-1", status: "inProgress" } });
      case "thread/turns/list": return ok({ data: ran ? [{ id: "turn-1", status: name === "daemon" && state.loadedBy === "daemon" ? "inProgress" : "interrupted", completedAt: null }] : [], nextCursor: null });
      case "thread/items/list": return ok({ data: [{ turnId: "turn-1", item: { id: "i1", type: "userMessage", content: state.input } }], nextCursor: null });
      default: throw Error(method);
    }
  } });
  let ran = false;
  const chat = nextChat("codex-old", {
    connect: async () => ({ ok: true, value: server("daemon") }),
    async own(work) {
      if (ownServer) return { ok: false, reason: ownServer };
      const result = await work(server("own"));
      state.loadedBy = "";
      return result;
    },
    async isInsideDesktop() { return livesIn === "desktop"; },
    async open(link) {
      did.push(`open ${link}`);
      if (opens === "at once") { ran = true; state.queued = []; }
      return { ok: opens !== "fails", async giveBack() { did.push("focus back"); } };
    },
    opensWithinMs: 30,
  });
  const saved: StartIdentity[] = [];
  const start = (refuses?: string) => chat.start(request, async (about, issue) => { if (refuses) return refuses; saved.push(about); issue(); return undefined; });
  return { chat, start, did, saved, state, runs(): void { ran = true; state.queued = []; } };
}

test("an old chat in Desktop: the thread is free before its message is queued, and Desktop starts it", async () => {
  const f = codex({ livesIn: "desktop" });
  expect(await f.start()).toEqual({ kind: "started", worker: { id: "codex-next", sessionId: "next", firstTurn: "turn-1" } });
  expect(f.did.filter((each) => !each.startsWith("daemon closes"))).toEqual(["own: thread/start", "own: thread/name/set", "own: thread/settings/update", "daemon: thread/queue/add", `open ${LINK}`, "focus back"]);
  expect(f.state.input).toEqual([{ type: "text", text: "oversee-crew alpha" }, { type: "skill", name: "spec", path: request.skill }]);
  expect(f.saved).toEqual([{ title: request.title, cwd: "/crm", sentAt: expect.any(String), thread: { id: "next", digest: expect.any(String) } }]);
  expect(await f.chat.find(f.saved[0]!, true)).toMatchObject({ kind: "found", worker: { id: "codex-next" } });
});

test("an old chat on the daemon: the next one starts there, with the same rights before its first turn", async () => {
  const f = codex({ livesIn: "daemon" });
  expect(await f.start()).toMatchObject({ kind: "started", worker: { id: "codex-next" } });
  expect(f.did.filter((each) => /settings|turn|open|queue/.test(each))).toEqual(["daemon: thread/settings/update", "daemon: turn/start"]);
});

test.each<[string, World, string]>([
  ["nobody knows which app the old chat is in", { livesIn: "elsewhere" }, "neither"],
  ["Codex can't be started", { livesIn: "desktop", ownServer: "no codex here" }, "no codex here"],
  ["Desktop would get other rights", { livesIn: "desktop", stores: { approval_policy: "never", approvals_reviewer: "user", permission_profile: { type: "disabled" } } }, "rights"],
  ["the daemon would give other rights", { livesIn: "daemon", stores: { approval_policy: "never", approvals_reviewer: "user", permission_profile: { type: "disabled" } } }, "rights"],
])("%s: nothing is sent", async (_, world, reason) => {
  const f = codex(world), outcome = await f.start();
  expect(outcome).toMatchObject({ kind: "not-started", reason: expect.stringContaining(reason) });
  expect(f.saved).toEqual([]);
  expect(f.did.filter((each) => /queue|turn|open/.test(each))).toEqual([]);
});

test("another process has the move: its message is never queued", async () => {
  const f = codex({ livesIn: "desktop" });
  expect(await f.start("somebody else took the crew over")).toEqual({ kind: "not-started", reason: "somebody else took the crew over" });
  expect(f.did).not.toContain("daemon: thread/queue/add");
});

test.each(["never", "fails"] as const)("Desktop %s opens it: the message is taken back, so it can't start later", async (opens) => {
  const f = codex({ livesIn: "desktop", opens });
  expect(await f.start()).toMatchObject({ kind: "not-started" });
  expect(f.state.queued).toEqual([]);
});

test("a message that can't be taken back may still start: nobody knows", async () => {
  expect(await codex({ livesIn: "desktop", opens: "never", takesBack: false }).start()).toMatchObject({ kind: "uncertain" });
  const f = codex({ livesIn: "desktop", queue: "refuses" });
  expect(await f.start()).toMatchObject({ kind: "uncertain" });
  // Nobody needs to see a chat without a message.
  expect(f.did).not.toContain(`open ${LINK}`);
});

test("the answer of the queue gets lost: the message is there, so Desktop opens it all the same", async () => {
  expect(await codex({ livesIn: "desktop", queue: "no answer" }).start()).toMatchObject({ kind: "started" });
});

test("a process that died after it queued the message: the next one takes only that message back, and not while it may still run", async () => {
  const f = codex({ livesIn: "desktop", opens: "never", takesBack: false });
  await f.start();
  const again = codex({ livesIn: "desktop" });
  again.state.queued.push({ id: "q0", clientUserMessageId: "a person's" }, { id: "q1", clientUserMessageId: "next" });
  expect(await again.chat.find(f.saved[0]!, false)).toMatchObject({ kind: "unknown" });
  expect(again.did).not.toContain("daemon: thread/queue/delete");
  expect(await again.chat.find(f.saved[0]!, true)).toEqual({ kind: "absent" });
  expect(again.did.filter((each) => each.includes("delete"))).toHaveLength(1);
});
