import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { chatSize, rightsInLog, turnRuns } from "../runtime/codex/chat-log";
import { fileTail } from "../sessions/usage";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => (tree = createTree("codex-log-")));
afterEach(() => tree.cleanup());

// Rows as Codex 0.179 and 0.180 write them.
const count = (tokens: number) => ({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 9_999_999 }, last_token_usage: { input_tokens: tokens, cached_input_tokens: tokens - 5 }, model_context_window: 828_400 } } });
const output = (length: number) => ({ type: "response_item", payload: { type: "function_call_output", output: "x".repeat(length) } });
const FULL = { approval_policy: "never", approvals_reviewer: "user", permission_profile: { type: "disabled" }, sandbox_policy: { type: "danger-full-access" } };
const turn = (rights: object) => ({ type: "turn_context", payload: rights });
const settings = (rights: object) => ({ type: "event_msg", payload: { type: "thread_settings_applied", thread_settings: rights } });
const event = (type: string) => ({ type: "event_msg", payload: { type } });

function log(...rows: object[]) {
  tree.write("log.jsonl", rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  return fileTail(join(tree.root, "log.jsonl"));
}

test("the size is the last count, also behind a tool result of 1 MB, and it brings its window", () => {
  expect(chatSize(log(count(90_000), count(653_000), output(1_100_000)))).toEqual({ tokens: 653_000, window: 828_400 });
  // Codex writes one without numbers before the first answer.
  expect(chatSize(log({ type: "event_msg", payload: { type: "token_count", info: null } }))).toEqual({});
  // Somebody else's text about such a row is no row.
  expect(chatSize(log({ type: "response_item", payload: { type: "message", text: JSON.stringify(count(653_000)) } }))).toEqual({});
});

test("a count of 0 says that the app just summarized the chat", () => {
  expect(chatSize(log(count(784_013), { type: "compacted", payload: {} }, count(0), output(10)))).toEqual({ tokens: 0, window: 828_400, isSummarized: true });
});

test("the rights are the latest ones, however far back, and what a person changed since counts", () => {
  const never = { approvalPolicy: "never", approvalsReviewer: "user", permissions: ":danger-full-access" } as const;
  expect(rightsInLog(log(turn({ ...FULL, approval_policy: "on-request" }), turn(FULL), output(9_000_000)))).toEqual({ ok: true, value: never });
  expect(rightsInLog(log(turn(FULL), settings({ ...FULL, approval_policy: "on-request", approvals_reviewer: "auto_review" })))).toEqual({ ok: true, value: { ...never, approvalPolicy: "on-request", approvalsReviewer: "auto_review" } });
  expect(rightsInLog(log(count(1)))).toMatchObject({ ok: false });
});

test.each<[string, object]>([
  ["a sandbox", { permission_profile: { type: "managed" }, sandbox_policy: { type: "workspace-write" } }],
  ["a named profile", { permission_profile: { type: "managed" }, active_permission_profile: { id: ":workspace" } }],
  ["single approvals", { approval_policy: { granular: { rules: true } } }],
  ["an approval policy nobody tried", { approval_policy: "untrusted" }],
  ["a reviewer nobody tried", { approvals_reviewer: "guardian_subagent" }],
  ["no word about the sandbox", { permission_profile: undefined }],
])("%s isn't passed on, because nobody has seen it hold in the next chat", (_, rights) => {
  expect(rightsInLog(log(turn(FULL), turn({ ...FULL, ...rights })))).toMatchObject({ ok: false });
});

test("whether its turn still runs", () => {
  expect(turnRuns(log(event("task_complete"), event("task_started"), output(2_000_000)))).toBeTrue();
  for (const end of ["task_complete", "turn_aborted"]) expect(turnRuns(log(event("task_started"), event(end), count(5)))).toBeFalse();
  expect(turnRuns(log(count(5)))).toBeFalse();
});
