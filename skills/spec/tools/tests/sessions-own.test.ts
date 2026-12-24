import { expect, test } from "bun:test";
import { ownSession, ownSessionId } from "../sessions/own";

test("the environment says who runs a command, in the words claims and rows use", () => {
  expect(ownSessionId({ CLAUDE_CODE_SESSION_ID: "abc", CODEX_THREAD_ID: "" })).toBe("abc");
  expect(ownSessionId({ CODEX_THREAD_ID: "abc", CODEX_SESSION_ID: "other" })).toBe("codex-abc");
  expect(ownSession({ CODEX_THREAD_ID: "abc" })).toMatchObject({ source: { runtime: "codex" }, id: "abc" });
});

test("nobody runs it when nothing is set, and when both apps are", () => {
  for (const env of [{}, { CLAUDE_CODE_SESSION_ID: "" }, { CLAUDE_CODE_SESSION_ID: " " }, { CLAUDE_CODE_SESSION_ID: "abc", CODEX_THREAD_ID: "abc" }])
    expect(ownSessionId(env)).toBeUndefined();
});
