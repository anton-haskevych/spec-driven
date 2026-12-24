import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { codexHookResponse } from "../hooks/codex";
import { patchPaths } from "../hooks/codex-patch";
import { hookDir } from "../hooks/codex-state";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const id = "a:b";
const file = "docs/specs/checkout/ledger/test.md";
const patch = (body: string) => ({ command: `*** Begin Patch\n${body}\n*** End Patch\n` });
const edit = patch("*** Update File: src/a.ts\n@@\n-old\n+new");
const add = patch(`*** Add File: ${file}\n+# New`);
let tree: Tree;
let cwd: string;
let stateDir: string;
let runner: ReturnType<typeof stubRunner>;

beforeEach(() => {
  tree = createTree("native-hook-");
  cwd = realpathSync(tree.root);
  tree.write(".git/HEAD", "ref: refs/heads/main\n");
  stateDir = join(cwd, "state");
  runner = stubRunner([
    [["git", "--no-optional-locks", "status"], { stdout: `?? ${file}\0` }],
    [["git", "remote"], { stdout: "" }],
  ]);
});
afterEach(() => tree.cleanup());

function event(name: string, input: unknown = edit, extra: Record<string, unknown> = {}) {
  return codexHookResponse({ session_id: id, cwd, hook_event_name: name, tool_name: "apply_patch", tool_input: input, ...extra },
    { runner, stateDir });
}

test("patch extraction includes both sides of moves, additions and deletes and ignores diff content", () => {
  const input = patch("*** Delete File: gone\n*** Update File: old\n*** Move to: new path\n@@\n-x\n+*** Update File: fake\n*** Add File: created\n+content");
  expect(patchPaths(input, cwd)).toEqual({ removed: [join(cwd, "gone"), join(cwd, "old")], changed: [join(cwd, "new path"), join(cwd, "created")] });
  expect(patchPaths({ command: edit.command.replaceAll("\n", "\r\n") }, cwd)?.changed).toEqual([join(cwd, "src/a.ts")]);
  for (const body of ["", "bad", "*** Add File: a\n*** Move to: b", "*** Delete File: a\n+bad", "*** Update File: a\nbad", "*** Update File: a\n*** Move to: "]) {
    expect(patchPaths(patch(body), cwd)).toBeUndefined();
  }
});

test("sessions that never edit a spec leave no state and run nothing", () => {
  for (const name of ["PostToolUse", "Stop", "SessionEnd"]) expect(event(name)).toBeUndefined();
  expect(event("PostToolUse", add, { tool_name: "Bash" })).toBeUndefined();
  expect(existsSync(stateDir)).toBe(false);
  expect(runner.calls).toEqual([]);
});

test("an unsaved spec edit is named once at Stop, for its own session only", () => {
  tree.write(file, "# New\n");
  expect(event("PostToolUse", add)).toBeUndefined();
  expect(event("Stop", undefined, { stop_hook_active: true })).toBeUndefined();
  expect(event("Stop", undefined, { session_id: "ab" })).toBeUndefined();
  expect(event("Stop", undefined, { agent_id: "child" })).toBeUndefined();
  const message = event("Stop");
  expect(JSON.parse(message ?? "{}").systemMessage).toContain("spec-driven unsaved");
  expect(message).toContain(file);
  expect(message).not.toContain("push");
  expect(event("Stop")).toBeUndefined();
});

test("the end of a session clears its state, an older version's files included", () => {
  event("PostToolUse", add);
  const dir = hookDir(id, stateDir);
  writeFileSync(join(dir, "scope.json"), "{}");
  for (const extra of [{ reason: "other", agent_id: "child" }, { reason: "clear" }]) {
    event("SessionEnd", undefined, extra);
    expect(existsSync(dir)).toBeTrue();
  }
  event("SessionEnd", undefined, { reason: "other" });
  expect(existsSync(dir)).toBeFalse();
});

test("an edit that cannot be recorded says so instead of staying silent", () => {
  mkdirSync(join(stateDir, ".."), { recursive: true });
  writeFileSync(stateDir, "not a directory");
  expect(event("PostToolUse", add)).toContain("unsaved spec files");
});

test("the manifest starts the hook after each step, prompt and reopening, and its command records patches", () => {
  const plugin = JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8"));
  const { hooks } = JSON.parse(readFileSync(join(root, plugin.hooks), "utf8"));
  expect(Object.keys(hooks)).toEqual(["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop", "SessionEnd"]);
  expect(hooks.PostToolUse[0].matcher).toBeUndefined();
  tree.write(file, "# New\n");
  mkdirSync(stateDir);
  const input = { hook_event_name: "PostToolUse", session_id: id, cwd, tool_name: "apply_patch", tool_input: add };
  const result = Bun.spawnSync(["sh", "-c", hooks.PostToolUse[0].hooks[0].command], {
    cwd, env: { ...process.env, TMPDIR: stateDir, PLUGIN_ROOT: root }, stdin: Buffer.from(JSON.stringify(input)),
  });
  expect(result.exitCode).toBe(0);
  expect(event("Stop")).toContain(file);
});
