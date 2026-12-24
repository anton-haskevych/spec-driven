import { afterEach, beforeEach, expect, test } from "bun:test";
import { overseerStart } from "../crew/start-request";
import { claudeChat } from "../runtime/claude/overseer-chat";
import { codexAtWork, codexChat } from "../runtime/codex/overseer-chat";
import type { PersonMessage } from "../runtime/overseer-chat";
import { defaultClaudeHome } from "../sessions/live";
import { valueOf } from "./hub-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("chat-"); });
afterEach(() => tree.cleanup());

const SESSION = "48777164-0d07-4950-a27e-f5187ba29739";
const human = { origin: { kind: "human" } };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 10, minute)).toISOString();
let rows = 0;
const row = (text: unknown, more: object = {}) => ({ type: "user", uuid: `u${++rows}`, sessionId: SESSION, cwd: "/crm", message: { role: "user", content: text }, ...human, promptSource: "typed", ...more });
const answer = (text: string) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const queue = (operation: string, minute: number, content?: string) => ({ type: "queue-operation", operation, timestamp: at(minute), content });

async function claude(...lines: object[]): Promise<PersonMessage[]> {
  tree.write(`projects/-crm/${SESSION}.jsonl`, lines.map((line) => JSON.stringify(line)).join("\n") + "\n{\"type\":\"user\",\"origin\":{\"kind\":\"human\"");
  return valueOf(await claudeChat(tree.root).messages(SESSION));
}
const told = (messages: readonly PersonMessage[]) => messages.map(({ text, sender }) => sender === "person" ? text : `? ${text}`);

test("Claude: everything a person typed is found, also while the overseer worked and after it changed its folder", async () => {
  expect(told(await claude(
    row("Keep both reports private"),
    row([{ type: "text", text: "Use the new format" }, { type: "image" }], { promptSource: "suggestion_accepted", cwd: "/crm/other" }),
    { type: "attachment", uuid: "a1", attachment: { type: "queued_command", prompt: "Only for the weekly one", origin: { kind: "human" } } },
    row("<command-message>spec</command-message>\n<command-name>/spec</command-name>\n<command-args>oversee-crew reports</command-args>", { promptSource: "queued" }),
    row([{ type: "image" }]),
  ))).toEqual(["Keep both reports private", "Use the new format", "Only for the weekly one", "/spec oversee-crew reports", "[an attachment without text]"]);
});

test("Claude: nothing our tools, other agents or the app sent", async () => {
  expect(await claude(
    row("/spec oversee-crew", { promptSource: undefined }),
    row("a worker is done", { origin: { kind: "peer" } }),
    row("<task-notification>", { origin: { kind: "task-notification" }, promptSource: "system" }),
    { type: "attachment", uuid: "a1", attachment: { type: "queued_command", prompt: "wait ended", origin: { kind: "task-notification" } } },
    row([{ type: "tool_result", content: "ok" }], { origin: undefined, promptSource: undefined }),
    row("the skill's text", { isMeta: true }), row("a helper's task", { isSidechain: true }), row("a summary", { isCompactSummary: true }),
  )).toEqual([]);
});

test("Claude: a sender it doesn't name is unclear, never left out", async () => {
  expect(told(await claude(row("from the app", { promptSource: "sdk" }), row("from a later version", { promptSource: undefined })))).toEqual(["? from the app", "? from a later version"]);
});

test("Claude: what still waited in the queue when the session ended is found, and what arrived counts once", async () => {
  const [first, second, ...more] = await claude(row("Go"), queue("enqueue", 1, "Also the labels"), queue("dequeue", 2), row("Also the labels", { promptSource: "queued" }),
    queue("enqueue", 3, "<task-notification>x"), queue("enqueue", 4, "Pause after this"));
  expect(told([first!, second!, ...more])).toEqual(["Go", "Also the labels", "? Pause after this"]);
  expect(more[0]).toMatchObject({ id: `queued-${Date.parse(at(4))}`, at: Date.parse(at(4)) });
});

test("Claude: a short reply comes with the end of the answer before it", async () => {
  const [reply] = await claude(answer(`${"x".repeat(400)} 1. auto or 2. hold?`), { type: "assistant", message: { content: [{ type: "tool_use" }] } }, row("2", { uuid: "id", timestamp: at(5) }));
  expect(reply).toMatchObject({ id: "id", text: "2", at: Date.parse(at(5)) });
  expect(reply?.before).toMatch(/^… x+ 1\. auto or 2\. hold\?$/);
});

test("Claude: the ordinary command as launch prompt is ours. Any other text we started a chat with would count as typed", async () => {
  const command = "<command-message>spec-driven:spec</command-message>\n<command-name>/spec-driven:spec</command-name>\n<command-args>oversee-crew reports</command-args>";
  expect(overseerStart({ runtime: "claude", cwd: "/crm", title: "reports oversee-crew 2", spec: "reports", permissions: "default" }).prompt).toBe("/spec-driven:spec oversee-crew reports");
  // As 2.1.358 writes both.
  expect(told(await claude(row(command, { promptSource: undefined }), row("Pause")))).toEqual(["Pause"]);
  expect(told(await claude(row(`A move. ${command}`)))).toHaveLength(1);
});

test("Claude: the first message of a background chat is unclear, also as typed plain text. What a person types there later counts", async () => {
  const bg = { sessionKind: "bg" };
  expect(told(await claude(row("Release it", bg), row("Yes, go", bg)))).toEqual(["? Release it", "Yes, go"]);
  // Not every row of such a chat has to say it.
  expect(told(await claude(row("Release it"), { type: "system", ...bg }))).toEqual(["? Release it"]);
  // A tool's answer that only quotes such a row says nothing about this chat.
  expect(told(await claude(row("Release it"), { type: "user", message: { content: JSON.stringify(bg) } }))).toEqual(["Release it"]);
});

test("Claude: the permissions are those of its latest message, and never guessed", async () => {
  const read = async (...lines: object[]) => { await claude(...lines); return claudeChat(tree.root).permissions(SESSION); };
  const quoted = { type: "user", timestamp: at(9), toolUseResult: { permissionMode: "bypassPermissions" }, message: { content: '"permissionMode":"bypassPermissions"' } };
  expect(await read(row("Go", { permissionMode: "bypassPermissions", timestamp: at(1) }), row("a helper", { permissionMode: "plan", isSidechain: true, timestamp: at(3) }), row("On", { permissionMode: "acceptEdits", timestamp: at(2) }), quoted)).toEqual({ ok: true, value: "acceptEdits" });
  expect((await read(row("Go"), quoted)).ok).toBeFalse();
  expect((await claudeChat(tree.root).permissions("4efef1e3-0f75-4623-beeb-95b1e6509824")).ok).toBeFalse();
});

test("a chat that isn't there or doesn't answer is a problem, not an empty one", async () => {
  await claude();
  expect(await claudeChat(tree.root).messages("4efef1e3-0f75-4623-beeb-95b1e6509824")).toMatchObject({ ok: false });
  expect(await claudeChat(tree.root + "/none").messages(SESSION)).toMatchObject({ ok: false });
  expect(await codexChat(async () => ({ ok: false, reason: "offline" })).messages("codex-t")).toEqual({ ok: false, reason: "cannot reach Codex: offline" });
});

const user = (id: string, text: string) => ({ type: "userMessage", id, content: [{ type: "text", text }, { type: "skill", name: "spec" }] });

// Codex's server with one thread in it, page by page. A page that is too large ends the connection, as the real one does.
function codexThreadOf(items: { turnId: string; startedAtMs?: number; item: object }[]) {
  const asked: Record<string, unknown>[] = [];
  let closed = 0;
  const chat = codexChat(async () => ({ ok: true, value: { close() { closed++; }, async request(method, params) {
    asked.push({ method, ...params });
    if (method !== "thread/items/list") return { ok: false, reason: "invalid Codex RPC frame" };
    const from = Number(params.cursor ?? 0), to = from + Number(params.limit), data = items.slice(from, to);
    if (JSON.stringify(data).length > 2_000_000) return { ok: false, reason: "invalid Codex RPC frame" };
    return { ok: true, value: { data, nextCursor: to < items.length ? String(to) : null } };
  } } }));
  return { chat, asked, closed: () => closed };
}

test("Codex: a person's messages, with the first one unclear and what another thread sent left out", async () => {
  const { chat, closed } = codexThreadOf([
    { turnId: "t1", startedAtMs: 100_000, item: user("item-1", "oversee reports") }, { turnId: "t1", item: { type: "agentMessage", text: "Go?" } },
    { turnId: "t1", startedAtMs: 130_000, item: user("item-3", "Yes, both private") },
    { turnId: "t2", item: { type: "functionCallOutput", id: "item-4", name: "send_message_to_thread", output: "<codex_delegation>hi</codex_delegation>" } }, { turnId: "t2", item: user("item-5", "Pause then") },
  ]);
  expect(await chat.messages("codex-thread-c0ffee12")).toEqual({ ok: true, value: [
    { id: "item-1@c0ffee12", text: "oversee reports", sender: "unclear", at: 100_000 },
    { id: "item-3@c0ffee12", text: "Yes, both private", sender: "person", at: 130_000, before: "Go?" },
    { id: "item-5@c0ffee12", text: "Pause then", sender: "person", before: "Go?" },
  ] });
  expect(closed()).toBe(1);
});

test("Codex: a chat as long as an overseer's is read whole, although one answer may only hold 2 MB", async () => {
  const work = (n: number) => ({ turnId: "t1", item: { type: "commandExecution", id: `c${n}`, aggregatedOutput: "x".repeat(100_000) } });
  const { chat, asked } = codexThreadOf([{ turnId: "t1", item: user("first", "oversee reports") }, ...Array.from({ length: 60 }, (_, n) => work(n)), { turnId: "t1", item: user("last", "Pause then") }]);
  expect(await chat.messages("codex-t")).toMatchObject({ ok: true, value: [{ text: "oversee reports" }, { text: "Pause then" }] });
  // A picture alone can be larger than an answer may be.
  expect(asked.every(({ deferImages }) => deferImages === true)).toBeTrue();
});

test("how a person opens it. A Claude folder of their own is named, because a new terminal may not know it", async () => {
  expect(await claudeChat(defaultClaudeHome({})).show(SESSION)).toEqual({ command: "claude attach 48777164" });
  expect(await claudeChat("/Users/a b/.claude-work").show(SESSION)).toEqual({ command: "CLAUDE_CONFIG_DIR='/Users/a b/.claude-work' claude attach 48777164" });
});

test("Codex: only the server that runs a thread can write to it, so one on the shared server is opened in a terminal", async () => {
  const on = (type: string) => codexChat(async () => ({ ok: true, value: { close() {}, request: async () => ({ ok: true, value: { thread: { id: "t1", status: { type } } } }) } })).show("codex-t1");
  expect(await on("active")).toEqual({ command: "codex resume --remote unix:// t1" });
  expect(await on("notLoaded")).toEqual({ link: "codex://threads/t1" });
  expect(await codexChat(async () => ({ ok: false, reason: "offline" })).show("codex-t1")).toEqual({ link: "codex://threads/t1" });
});

test("Codex: an overseer is there as long as its turn runs, whichever server has it", async () => {
  const at = (...events: string[]) => {
    tree.write("log.jsonl", events.map((type) => JSON.stringify({ type: "event_msg", payload: { type } })).join("\n"));
    return codexAtWork("codex-t1", async () => ({ ok: true, value: { close() {}, request: async () => ({ ok: true, value: { thread: { id: "t1", path: `${tree.root}/log.jsonl` } } }) } }));
  };
  expect(await at("task_complete", "task_started")).toMatchObject({ ok: true, value: [{ sessionId: "codex-t1" }] });
  expect(await at("task_started", "task_complete")).toEqual({ ok: true, value: [] });
});

test("Codex: what a chat may do is read from its log, and a sandbox is refused with the reason", async () => {
  const rights = (profile: string) => {
    tree.write("log.jsonl", JSON.stringify({ type: "turn_context", payload: { approval_policy: "never", approvals_reviewer: "user", permission_profile: { type: profile } } }));
    return codexChat(async () => ({ ok: true, value: { close() {}, request: async () => ({ ok: true, value: { thread: { id: "t1", path: `${tree.root}/log.jsonl` } } }) } })).permissions("codex-t1");
  };
  expect(await rights("disabled")).toEqual({ ok: true, value: '{"approvalPolicy":"never","approvalsReviewer":"user","permissions":":danger-full-access"}' });
  expect(await rights("managed")).toMatchObject({ ok: false, reason: expect.stringContaining("sandbox") });
});
