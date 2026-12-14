import { expect, test } from "bun:test";
import { launchInput } from "./installed-claude-launch-input";

function invitation() {
  const sessionId = crypto.randomUUID(), promptId = crypto.randomUUID(), cwd = "/pilot/trees/alpha";
  const account = { cwd, sessionId, userType: "external", entrypoint: "sdk-cli", isSidechain: false };
  const expected = { cwd, sessionId, pluginRoot: "/qa/plugin", command: "read receiver receipt", prompt: "/spec-driven:spec execute alpha 1" };
  const content = "<command-message>spec-driven:spec</command-message>\n<command-name>/spec-driven:spec</command-name>\n<command-args>execute alpha 1</command-args>";
  const first = { ...account, uuid: crypto.randomUUID(), type: "user", parentUuid: null, rowSource: "local",
    turnOrigin: "sdk", promptId, turnPromptId: promptId, turnPosition: { promptIndex: 0, turnIndex: 1 }, message: { role: "user", content } };
  const metadata = { ...account, uuid: crypto.randomUUID(), type: "user", rowSource: "local", isMeta: true, turnCompanion: true,
    promptId, parentUuid: first.uuid, message: { role: "user", content: [
      { type: "text", text: "Base directory for this skill: /qa/plugin/skills/spec\n\n# /spec — Feature Spec" },
    ] } };
  const tool = { ...account, uuid: crypto.randomUUID(), type: "assistant", message: { role: "assistant", content: [
    { type: "tool_use", name: "Bash", id: "call", input: { command: expected.command } },
  ] } };
  return { first, metadata, tool, expected };
}

const lines = (...rows: object[]) => rows.map(row => JSON.stringify(row) + "\n").join("");

test("SDK slash delivery binds the selected skill, prompt, one linked companion and the current command", () => {
  const { first, metadata, tool, expected } = invitation();
  const text = lines(first, metadata, tool);
  expect(launchInput(text, expected)).toMatchObject({ firstTurn: first.uuid, companion: metadata.uuid, tool: tool.uuid });
  for (const changed of [{ ...first, promptSource: "sdk" }, { ...first, parentUuid: crypto.randomUUID() },
    { ...first, turnPosition: { promptIndex: 0, turnIndex: 2 } }, { ...first, isSynthetic: true }]) {
    expect(launchInput(lines(changed, metadata, tool), expected)).toBeUndefined();
  }
  for (const changed of [{ ...metadata, parentUuid: null }, { ...metadata, promptId: crypto.randomUUID() },
    { ...metadata, turnCompanion: false }, { ...metadata, cwd: "/elsewhere" }, { ...metadata, isMeta: false }]) {
    expect(launchInput(lines(first, changed, tool), expected)).toBeUndefined();
  }
  expect(launchInput(text.replace("execute alpha 1", "execute alpha 2"), expected)).toBeUndefined();
  expect(launchInput(text, { ...expected, pluginRoot: "/other" })).toBeUndefined();
  expect(launchInput(text, { ...expected, command: "different" })).toBeUndefined();
  expect(launchInput(lines(first, tool), expected)).toBeUndefined();
  expect(launchInput(lines(first, metadata, tool, { ...tool, uuid: crypto.randomUUID() }), expected)).toBeUndefined();
  expect(launchInput(lines(first, metadata, tool, { ...first, uuid: crypto.randomUUID() }), expected)).toBeUndefined();
  expect(launchInput(text.trimEnd(), expected)).toBeUndefined();
});
