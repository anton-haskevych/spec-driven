import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bindCodexHooks, hookDir, LOCAL_CODEX } from "../hooks/codex-scope";
import { codexHookResponse, lastCodexTokens } from "../hooks/codex";
import { patchPaths } from "../hooks/codex-patch";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { LocalPilot } from "../runtime/workflow-capabilities";
import { runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const assets = inspectCandidate(root);
if (!assets.ok) throw new Error(assets.reason);
const candidate = assets.value;
const id = "a:b";
const target: LocalPilot = { mode: "execute", kind: "local-pilot", spec: "checkout", phase: "2" };
const file = "docs/specs/checkout/ledger/test.md";
const patch = (body: string) => ({ command: `*** Begin Patch\n${body}\n*** End Patch\n` });
const edit = patch("*** Update File: src/a.ts\n@@\n-old\n+new");
const add = patch(`*** Add File: ${file}\n+# Invalid`);
let tree: Tree;
let cwd: string;
let stateDir: string;
let runner: ReturnType<typeof stubRunner>;

beforeEach(() => {
  tree = createTree("native-hook-");
  cwd = realpathSync(tree.root);
  tree.write(".git/HEAD", "ref: refs/heads/main\n");
  tree.write("docs/specs/_ledger/test.md", "---\npaths: [src/**]\n---\n# Count once\nExample text.\n");
  stateDir = join(cwd, "state");
  runner = stubRunner([
    [["git", "--no-optional-locks", "status"], { stdout: `?? ${file}\0` }],
    [["git", "remote"], { stdout: "" }],
  ]);
});
afterEach(() => tree.cleanup());

function bind(pilot = target, revision = candidate.revision) {
  return bindCodexHooks(runtimeSession({ source: LOCAL_CODEX, id }, { cwd }), pilot, {
    assets: { ...candidate, revision }, hookStateDir: stateDir, runner, now: () => "2026-12-11T10:00:00Z",
  });
}

function event(name: string, input: unknown = edit, extra: Record<string, unknown> = {}) {
  return codexHookResponse({ session_id: id, cwd, hook_event_name: name, tool_name: "apply_patch", tool_input: input, ...extra },
    { root, runner, stateDir });
}

test("patch extraction includes both sides of moves, additions and deletes and ignores diff content", () => {
  const input = patch("*** Delete File: gone\n*** Update File: old\n*** Move to: new path\n@@\n-x\n+*** Update File: fake\n*** Add File: created\n+content");
  expect(patchPaths(input, cwd)).toEqual({ removed: [join(cwd, "gone"), join(cwd, "old")], changed: [join(cwd, "new path"), join(cwd, "created")] });
  expect(patchPaths({ command: edit.command.replaceAll("\n", "\r\n") }, cwd)?.changed).toEqual([join(cwd, "src/a.ts")]);
  for (const body of ["", "bad", "*** Add File: a\n*** Move to: b", "*** Delete File: a\n+bad", "*** Update File: a\nbad", "*** Update File: a\n*** Move to: "]) {
    expect(patchPaths(patch(body), cwd)).toBeUndefined();
  }
});

test("plain chats and unconfirmed pickup do no work, even with a matching lesson", () => {
  expect(bind({ ...target, mode: "resume" })).toBeUndefined();
  expect(bind({ ...target, mode: "status" })).toBeUndefined();
  expect(event("PreToolUse")).toBeUndefined();
  expect(event("PostToolUse")).toBeUndefined();
  expect(event("Stop")).toBeUndefined();
  expect(existsSync(stateDir)).toBe(false);
  expect(runner.calls).toEqual([]);
  expect(bind({ ...target, mode: "resume", confirmed: true })).toContain("explicit");
  expect(event("PreToolUse")).toContain("Count once");
});

test("recall is bounded across an entire patch and does not leak between sessions, paths or candidates", () => {
  expect(bind()).toContain("explicit");
  expect(event("PreToolUse", edit, { session_id: "ab" })).toBeUndefined();
  expect(event("PreToolUse", edit, { cwd: root })).toBeUndefined();
  expect(event("PreToolUse", edit, { tool_name: "Bash" })).toBeUndefined();
  symlinkSync(root, join(cwd, "src"));
  expect(event("PreToolUse", edit)).not.toContain("Count once");
  for (let i = 0; i < 5; i++) tree.write(`docs/specs/_ledger/lesson${i}.md`, `---\npaths: [lib/**]\n---\n# Hint ${i}\n`);
  const several = patch("*** Add File: lib/a.ts\n+one\n*** Add File: lib/b.ts\n+two");
  const first = event("PreToolUse", several, { tool_use_id: "1" });
  expect(first?.match(/Hint/g)).toHaveLength(3);
  expect(event("PreToolUse", several, { tool_use_id: "1" })).toBeUndefined();
  expect(event("PreToolUse", several, { tool_use_id: "2" })?.match(/Hint/g)).toHaveLength(2);
  expect(event("PreToolUse", several)).toBeUndefined();
  expect(event("PreToolUse", patch("*** Delete File: ../alien"))).toContain("outside");
  expect(event("PreToolUse", { command: "malformed" })).toContain("explicit");
  bind(target, "stale");
  expect(event("PreToolUse", edit)).toContain("fresh session");
});

test("post-edit validation reports actual bytes, preserves results and clears after correction", () => {
  bind();
  tree.write(file, "# Invalid\n");
  const result = JSON.parse(event("PostToolUse", add, { tool_use_id: "post" }) ?? "{}");
  expect(result.hookSpecificOutput.hookEventName).toBe("PostToolUse");
  expect(result.hookSpecificOutput.additionalContext).toContain("no frontmatter");
  expect(result.decision).toBeUndefined();
  expect(event("PostToolUse", add, { tool_use_id: "post" })).toBeUndefined();
  tree.write(file, "---\nkind: gotcha\napplies-to: [phase 2]\ncreated: 2026-12-11\n---\n# Fixed\nDone.\n");
  expect(event("PostToolUse", add)).toBeUndefined();
  expect(event("PostToolUse", patch(`*** Delete File: ${file}`))).toContain("full spec doctor");
  expect(event("PostToolUse", undefined, { tool_input: {} })).toContain("explicit");
});

test("ordinary edits still produce one local-only unsaved notice and Stop never removes scope", () => {
  tree.write(file, "# Invalid\n");
  expect(event("PostToolUse", add)).toBeUndefined();
  expect(event("Stop", undefined, { stop_hook_active: true })).toBeUndefined();
  const message = event("Stop");
  expect(JSON.parse(message ?? "{}").systemMessage).toContain("spec-driven unsaved");
  expect(message).toContain(file);
  expect(message).not.toContain("spec.ts");
  expect(message).not.toContain("push");
  expect(event("Stop")).toBeUndefined();
  bind();
  event("Stop");
  expect(event("PreToolUse")).toContain("Count once");
  event("SessionEnd", undefined, { reason: "other", agent_id: "child" });
  expect(event("PostToolUse", add)).toContain("no frontmatter");
  const dir = hookDir(id, stateDir);
  writeFileSync(join(dir, "unrelated"), "keep");
  event("SessionEnd", undefined, { reason: "other" });
  expect(readFileSync(join(dir, "unrelated"), "utf8")).toBe("keep");
  expect(event("PreToolUse")).toBeUndefined();
  expect(event("Stop")).toBeUndefined();
});

test("context budget uses the latest native input count without counting cached tokens twice", () => {
  const line = (input_tokens: number) => JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: {
    last_token_usage: { input_tokens, cached_input_tokens: 490000 }, total_token_usage: { input_tokens: 10000000 },
  } } });
  expect(lastCodexTokens(`${line(900000)}\n${line(550000)}`)).toBe(550000);
  const transcript_path = tree.write("usage.jsonl", line(550000));
  bind();
  const post = { tool_name: "Bash", transcript_path };
  expect(event("PostToolUse", undefined, { ...post, agent_id: "child" })).toBeUndefined();
  expect(event("PostToolUse", undefined, post)).toContain("550K");
  expect(event("PostToolUse", undefined, post)).toBeUndefined();
});

test("missing registration storage degrades to explicit checks", () => {
  writeFileSync(stateDir, "not a directory");
  expect(bind()).toContain("Could not register");
});

test("children and foreign sources cannot bind the parent's scope", () => {
  const ref = { source: LOCAL_CODEX, id };
  const child = runtimeSession(ref, { parent: { ...ref, id: "parent" }, cwd });
  const foreign = runtimeSession({ id, source: { runtime: "claude", key: "local" } }, { cwd });
  for (const session of [child, foreign]) {
    expect(bindCodexHooks(session, target, { assets: candidate, hookStateDir: stateDir, runner, now: () => "" })).toBeUndefined();
  }
  expect(existsSync(stateDir)).toBe(false);
});

test("manifest registers one independent native path and its command can deliver recall", () => {
  const plugin = JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8"));
  expect(plugin.hooks).toBe("./codex-hooks/hooks.json");
  const { hooks } = JSON.parse(readFileSync(join(root, plugin.hooks), "utf8"));
  expect(Object.keys(hooks)).toEqual(["PreToolUse", "PostToolUse", "Stop", "SessionEnd"]);
  for (const entries of Object.values(hooks)) {
    expect(entries).toEqual([expect.objectContaining({ hooks: [{ command: 'bun "${PLUGIN_ROOT}/skills/spec/tools/hooks/codex.ts"', type: "command", timeout: expect.any(Number) }] })]);
  }
  bind();
  const input = { hook_event_name: "PreToolUse", session_id: id, cwd, tool_name: "apply_patch", tool_input: edit };
  const result = Bun.spawnSync(["sh", "-c", hooks.PreToolUse[0].hooks[0].command], {
    cwd, env: { ...process.env, TMPDIR: stateDir, PLUGIN_ROOT: root }, stdin: Buffer.from(JSON.stringify(input)),
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain("Count once");
});
