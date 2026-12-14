import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { legacyClaudeRef } from "../sessions/own";
import { answer, explicitGrant, readStream, validInit } from "./installed-claude-file-stream";
import { createTree } from "./tree";

test("isolated SDK approvals require matching Bash, final, result and user turns without altering CLI classification", async () => {
  const tree = createTree("controlled-approvals-");
  try {
    const home = realpathSync(tree.root);
    const session = crypto.randomUUID();
    const cwd = home + "/pilot";
    const assets = { root: home + "/installer/package", version: "test", revision: "sha256:" + "a".repeat(64) };
    const caller: ClaudeEntryReceipt = { kind: "claude-entry", ref: legacyClaudeRef(session), pid: process.pid, procStart: "test",
      assetsAtEntry: assets, common: cwd + "/.git", gitDir: cwd + "/.git", scope: "user", selectionId: crypto.randomUUID(), cwd };
    const plugin = { name: "spec-driven", source: "spec-driven@inline", path: assets.root, version: assets.version };
    const init = { type: "system", subtype: "init", cwd, session_id: session, plugins: [plugin] };
    expect(validInit(init, caller)).toBeTrue();
    for (const bad of [{ plugins: [plugin, plugin] }, { session_id: "other" }, { cwd: "/other" }, { plugins: [{ ...plugin, path: home }] }]) {
      expect(validInit({ ...init, ...bad }, caller)).toBeFalse();
    }
    const text = "handoff alpha 1";
    const head = "b".repeat(40);
    const question = "Verify this exact note.";
    const bash = { type: "tool_use", name: "Bash", id: "tool-1", input: { command: "run the controller" } };
    const user = (content: string) => ({ type: "user", message: { role: "user", content } });
    const event = (item: object) => ({ type: "assistant", session_id: session, uuid: crypto.randomUUID(),
      message: { role: "assistant", content: [item] } });
    const request = user(text);
    const tool = event(bash);
    const assistant = event({ type: "text", text: question });
    const result = { type: "result", session_id: session, result: question, is_error: false };
    const reply = user(answer["file-note"]);
    const grant = { approved: true, action: "file-note", head, request, tool, assistant, result, reply };
    const file = "projects/fixture/" + session + ".jsonl";
    const rows = [request, tool, assistant, reply].map(row => ({ sessionId: session, cwd, uuid: crypto.randomUUID(),
      entrypoint: "sdk-cli", rowSource: "local", promptSource: "sdk", turnOrigin: "sdk", isSidechain: false, ...row }));
    const write = (items: object[]) => tree.write(file, items.map(row => JSON.stringify(row)).join("\n") + "\n");
    write(rows);
    const stream = readStream(home, caller);
    if (!stream) throw Error("expected scripted proof");
    expect(await readPickupTurns(home, cwd, session, new AbortController().signal)).toBeUndefined();
    const allowed = (value: unknown) => explicitGrant(value, session, "file-note", head, text, question, stream);
    expect(allowed(grant)).toBeTrue();
    for (const bad of [{ approved: false }, { unanswered: true }, { action: "handoff" }, { head: "c".repeat(40) },
      { tool: { ...tool, uuid: crypto.randomUUID() } }, { tool: { ...event({ ...bash, name: "Read" }), uuid: tool.uuid } },
      { tool: { ...event({ ...bash, input: { command: "another command" } }), uuid: tool.uuid } },
      { assistant: { ...assistant, session_id: "another" } }, { assistant: event({ type: "text", text: question }) },
      { result: { ...result, is_error: true } }, { result: { ...result, result: question + "!" } },
      { request: user("handoff alpha 2") }, { reply: user(answer.handoff) }, { reply: { ...reply, session_id: "other" } }]) {
      expect(allowed({ ...grant, ...bad })).toBeFalse();
    }
    for (const bad of [{ entrypoint: "cli" }, { isSidechain: true }, { sessionId: crypto.randomUUID() }, { promptSource: "typed" }]) {
      write([...rows.slice(0, -1), { ...rows.at(-1), ...bad }]);
      expect(readStream(home, caller)).toBeUndefined();
    }
  } finally { tree.cleanup(); }
});
