import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import type { ActiveClaudeCapture, ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { legacyClaudeRef } from "../sessions/own";
import { boardStream } from "./installed-claude-board-stream";
import { createTree } from "./tree";

test("controlled board reads pin the SDK request, grant, init and active actor across refreshes", async () => {
  const tree = createTree("board-sdk-");
  try {
    const home = realpathSync(tree.root);
    const cwd = home + "/pilot";
    const session = crypto.randomUUID();
    const assets = { root: home + "/installer/package", version: "test", revision: "sha256:" + "a".repeat(64) };
    const receipt: ClaudeEntryReceipt = { kind: "claude-entry", ref: legacyClaudeRef(session), pid: process.pid, procStart: "test",
      assetsAtEntry: assets, common: cwd + "/.git", gitDir: cwd + "/.git", scope: "user", selectionId: crypto.randomUUID(), cwd };
    let actor = receipt;
    const active: ActiveClaudeCapture = { receipt, async refresh() { return { ok: true, value: actor }; } };
    const plugin = { name: "spec-driven", source: "spec-driven@inline", path: assets.root, version: assets.version };
    const init = { type: "system", subtype: "init", cwd, session_id: session, plugins: [plugin] };
    tree.write("claude-init.json", JSON.stringify(init));
    const grant = "claude-join.json";
    tree.write(grant, JSON.stringify({ approved: true }));
    const text = "join alpha";
    const promptId = crypto.randomUUID();
    const row = { sessionId: session, cwd, isSidechain: false, entrypoint: "sdk-cli", rowSource: "local", promptSource: "sdk", turnOrigin: "sdk" };
    const prompt = { ...row, type: "user", uuid: crypto.randomUUID(), message: { role: "user", content: text },
      promptId, turnPromptId: promptId, turnPosition: { promptIndex: 0, turnIndex: 1 } };
    const question = { ...row, type: "assistant", uuid: crypto.randomUUID(),
      message: { role: "assistant", content: [{ type: "text", text: "Question?" }] } };
    const replyId = crypto.randomUUID();
    const reply = { ...prompt, uuid: crypto.randomUUID(), promptId: replyId, turnPromptId: replyId, turnPosition: { promptIndex: 0, turnIndex: 2 },
      message: { role: "user", content: "Yes, join this spec" } };
    const write = (first: object) => tree.write("projects/pilot/" + session + ".jsonl",
      [first, question, reply].map(value => JSON.stringify(value)).join("\n") + "\n");
    const connect = () => boardStream(active, { root: home, home, request: { action: "join", spec: "alpha" }, text, confirm: true });
    const read = (stream: ReturnType<typeof boardStream>) => stream.read(home, cwd, session, AbortSignal.timeout(1000));
    for (const change of [{ promptId: replyId, turnPromptId: replyId }, { turnPosition: null }, { promptSource: "typed" },
      { turnPromptId: replyId }, { turnPosition: { promptIndex: 0, turnIndex: 2 } }]) {
      write({ ...prompt, ...change });
      expect(await read(connect())).toBeUndefined();
    }
    write(prompt);
    const stream = connect();
    expect((await read(stream))?.previous).toMatchObject({ promptId, promptIndex: 0, turnIndex: 1, text, final: "Question?" });
    actor = { ...receipt, procStart: "replaced" };
    expect(await read(stream)).toBeUndefined();
    actor = receipt;
    tree.write(grant, JSON.stringify({ approved: false }));
    expect(await read(stream)).toBeUndefined();
    const changed = connect();
    tree.write("claude-init.json", JSON.stringify({ ...init, plugins: [plugin, plugin] }));
    expect(await read(changed)).toBeUndefined();
  } finally { tree.cleanup(); }
});
