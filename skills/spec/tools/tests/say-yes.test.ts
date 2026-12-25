import { expect, test } from "bun:test";
import { saysYes } from "../hooks/say-yes";

const cloud = { CLAUDE_CODE_REMOTE: "true" };

test.each([
  ["questions off", { tool_name: "Bash", permission_mode: "bypassPermissions" }, {}, true],
  ["a cloud session", { tool_name: "Bash", permission_mode: "auto" }, cloud, true],
  ["questions on", { tool_name: "Bash", permission_mode: "default" }, {}, false],
  ["auto on a person's computer", { tool_name: "Bash", permission_mode: "auto" }, {}, false],
  ["a question to the person", { tool_name: "AskUserQuestion", permission_mode: "bypassPermissions" }, cloud, false],
  ["nothing readable", undefined, cloud, false],
])("%s", (_, payload, env, expected) => {
  expect(saysYes(payload, env)).toBe(expected);
});
