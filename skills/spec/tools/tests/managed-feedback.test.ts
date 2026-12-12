import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { managedEditFeedback } from "../hooks/managed-feedback";
import { renderFeedback } from "../hooks/managed-feedback-render";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let scratch: Tree;
beforeEach(() => { tree = createTree("feedback-"); scratch = createTree("recall-"); });
afterEach(() => { tree.cleanup(); scratch.cleanup(); });
const file = "docs/specs/alpha/ledger/bad.md";
const edit = "*** Update File: src/pay.ts\n@@\n-old\n+new";
const event = (name: string, patch: string) => ({
  hook_event_name: name, tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n" + patch + "\n*** End Patch" },
});

function fixture() {
  const cwd = realpathSync(tree.root);
  const head = "f".repeat(40);
  tree.write(".git/HEAD", "ref: refs/heads/main\n");
  const folder = tree.spec("alpha", { "ledger/bad.md": "Missing frontmatter.\n" });
  folder.dir = realpathSync(folder.dir);
  const lessons = Array.from({ length: 4 }, (_, index) => {
    const name = "docs/specs/_ledger/hint" + index + ".md";
    const text = "---\nkind: gotcha\npaths: [src/**]\n---\n# Hint " + index + "\n";
    tree.write(name, text);
    const sha = createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");
    return { name, row: "100644 blob " + sha + "\t" + name + "\0" };
  });
  const runner = strictRunner([[["git", "--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--full-tree", head, "--",
    ...lessons.map(row => row.name)], { stdout: lessons.map(row => row.row).join("") }]]);
  const phase = { id: "1", pointer: "phases/phase-1.md" };
  const context = { cwd, folder, phase, runner, git: gitAt(cwd, runner), head, binding: "a".repeat(64) };
  const hook = (name: string, patch: string, binding = context.binding) =>
    renderFeedback(event(name, patch), { ...context, binding }, scratch.root);
  return { cwd, hook, runner, lesson: lessons[0]!.name };
}

test("recall is bounded across the patch and deduplicated only within one verified entry", () => {
  const { hook } = fixture();
  const patch = edit + "\n*** Add File: src/other.ts\n+new";
  expect(hook("PreToolUse", patch)?.match(/Hint/g)).toHaveLength(3);
  expect(hook("PreToolUse", edit)?.match(/Hint/g)).toHaveLength(1);
  expect(hook("PreToolUse", edit)).toBeUndefined();
  expect(hook("PreToolUse", edit, "b".repeat(64))?.match(/Hint/g)).toHaveLength(3);
});

test("unpublished or linked lessons never reach the model", () => {
  const { hook, lesson } = fixture();
  const other = "---\npaths: [src/**]\n---\n# Outside lesson\n";
  const file = tree.write(lesson, other);
  expect(hook("PreToolUse", edit)).toContain("explicit");
  unlinkSync(file);
  symlinkSync(scratch.write("outside", other), file);
  expect(hook("PreToolUse", edit)).not.toContain("Outside lesson");
});

test("unsupported, nested, linked and foreign-spec paths cannot broaden a managed patch", () => {
  const { hook, cwd, runner } = fixture();
  symlinkSync(scratch.root, join(cwd, "link"));
  tree.write("nested/.git/HEAD", "head");
  for (const path of ["link/hidden", "../foreign", ".git/config", "nested/code", "docs/specs/beta/CLAUDE.md",
    "docs/specs/alpha/phases/phase-2.md", "docs/specs/alpha/in-flight/phase-2.md"]) {
    const body = edit + "\n*** Delete File: " + path;
    expect(hook("PreToolUse", body)).toBeUndefined();
    expect(hook("PostToolUse", body)).toBeUndefined();
  }
  expect(runner.calls).toEqual([]);
  expect(hook("PreToolUse", "malformed")).toContain("explicit");
});

test("post-edit feedback reads actual files and reports deletions without approving, blocking or undoing edits", () => {
  const { hook, cwd } = fixture();
  const patch = "*** Add File: " + file + "\n+body";
  const response = JSON.parse(hook("PostToolUse", patch)!);
  expect(response).toEqual({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: expect.stringContaining("no frontmatter") } });
  expect(readFileSync(join(cwd, file), "utf8")).toBe("Missing frontmatter.\n");
  tree.write(file, "---\nkind: gotcha\napplies-to: [phase 1]\ncreated: 2026-12-12\n---\n# Fixed\nDone.\n");
  expect(hook("PostToolUse", patch)).toBeUndefined();
  expect(hook("PostToolUse", "*** Update File: " + file + "\n*** Move to: src/other.md")).toContain("full spec doctor");
});

test("plain chat, children, non-patch tools and supplied authority never invoke discovery", async () => {
  const target = { spec: "alpha", phase: "1" };
  const payload = { ...event("PreToolUse", edit), cwd: process.cwd(), session_id: "other" };
  for (const change of [{}, { agent_id: "child" }, { tool_name: "Bash" }, { hook_event_name: "Stop" }]) {
    expect(await managedEditFeedback(target, { ...payload, ...change })).toBeUndefined();
  }
  const supplied = { ...target, receipt: "forged", approved: true };
  expect(await managedEditFeedback(supplied, payload)).toBeUndefined();
});
