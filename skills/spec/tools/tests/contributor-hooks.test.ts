import { expect, test } from "bun:test";
import { chmodSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { feedback } from "../../../../scripts/contributor-checks";
import { lintConfig } from "./lint-config";
import { createTree, type Tree } from "./tree";

test("project edit hooks report changed destinations only, from nested directories on either host", async () => {
  const tree = createTree();
  try {
    tree.write(".git/HEAD", "");
    const root = realpathSync(tree.root);
    const folder = "skills/spec/tools/core";
    const cwd = join(root, folder);
    const bad = "export function parse(s: string) { try { return JSON.parse(s) } catch { return undefined } }";
    tree.write(folder + "/moved.ts", bad);
    tree.write(folder + "/old.ts", "debugger;");
    const event = { cwd, hook_event_name: "PostToolUse" };
    const edit = (file_path: string) => feedback(root, { ...event, tool_name: "Edit", tool_input: { file_path } });
    const patch = (command: string) => feedback(root, { ...event, tool_name: "apply_patch",
      tool_input: { command: "*** Begin Patch\n" + command + "\n*** End Patch" } });
    const expected = { hookSpecificOutput: { hookEventName: "PostToolUse",
      additionalContext: folder + "/moved.ts:1 Use parseJson from core/json" } };
    expect(JSON.parse(await edit("moved.ts") ?? "{}")).toEqual(expected);
    expect(JSON.parse(await patch("*** Update File: old.ts\n*** Move to: moved.ts") ?? "{}")).toEqual(expected);
    expect(await patch("*** Delete File: old.ts")).toBeUndefined();
    expect(await edit(realpathSync(tree.write("src/moved.ts", bad)))).toBeUndefined();
    expect(await edit(realpathSync(tree.write(folder + "/other.ts", "")))).toBeUndefined();
    symlinkSync(join(cwd, "old.ts"), join(cwd, "link.ts"));
    expect(await edit("link.ts")).toBeUndefined();
    tree.write(folder + "/nested/.git/HEAD", "");
    expect(await edit(realpathSync(tree.write(folder + "/nested/copy.ts", "debugger;")))).toBeUndefined();
    symlinkSync(cwd, join(cwd, "alias"));
    expect(await edit("alias/old.ts")).toBeUndefined();
    expect(await edit("missing.ts")).toBeUndefined();
    const many = Array.from({ length: 20 }, (_, i) => bad.replace("parse(", "parse" + i + "(")).join("\n");
    const message = await edit(realpathSync(tree.write(folder + "/many.ts", many)));
    expect(JSON.parse(message!).hookSpecificOutput.additionalContext.split("\n")).toHaveLength(3);
  } finally { tree.cleanup(); }
});

const tools = "skills/spec/tools/";
const badRule = 'export const job = Bun.spawn(["git"]);';

function project(tree: Tree) {
  tree.write(".git/HEAD", "");
  tree.write(".codex-plugin/plugin.json", "{}");
  tree.write(".claude-plugin/plugin.json", "{}");
  lintConfig(tree);
  for (const path of [".claude/settings.json", ".codex/hooks.json", "scripts/contributor-checks.ts",
    ...["core/frontmatter", "core/spec-folders", "core/json", "hooks/codex-patch"].map(file => tools + file + ".ts")])
    tree.write(path, readFileSync(path, "utf8"));
  // Replay the registered shell commands without consulting a real repository.
  const git = tree.write("bin/git", '#!/bin/sh\nprintf "%s\\n" "$CHECKOUT"\n');
  chmodSync(git, 0o755);
  return realpathSync(tree.root);
}

function registered(root: string, tool: string, input: unknown) {
  const config = tool === "apply_patch" ? ".codex/hooks.json" : ".claude/settings.json";
  const [registration] = JSON.parse(readFileSync(join(root, config), "utf8")).hooks.PostToolUse;
  expect(new RegExp(registration.matcher).test(tool)).toBeTrue();
  const [{ command, timeout }] = registration.hooks;
  const cwd = join(root, "scripts");
  const event = { cwd, hook_event_name: "PostToolUse", tool_name: tool, tool_input: input };
  const result = Bun.spawnSync(["sh", "-c", command], {
    cwd, stdin: Buffer.from(JSON.stringify(event)), timeout: timeout * 1000,
    env: { ...process.env, PATH: root + "/bin:" + process.env.PATH, CHECKOUT: root, CLAUDE_PROJECT_DIR: root },
  });
  expect(result.exitCode).toBe(0);
  const output = result.stdout.toString();
  if (!output) return "";
  const { hookSpecificOutput } = JSON.parse(output);
  expect(hookSpecificOutput.hookEventName).toBe("PostToolUse");
  return hookSpecificOutput.additionalContext;
}

test("registered Claude and Codex commands report configured lint on a tenth moved destination and stay silent on clean edits", () => {
  const tree = createTree();
  try {
    const root = project(tree);
    const moved = tools + "crew/rules/moved.ts";
    const source = realpathSync(tree.write(moved, badRule));
    const first = Array.from({ length: 9 }, (_, i) => {
      const file = i % 2 ? "scripts/task" + i + ".ts" : tools + "tests/unit" + i + ".test.ts";
      tree.write(file, "export const n = 1;");
      return "*** Add File: ../" + file + "\n+export const n = 1;";
    });
    const patch = (paths: string[]) => registered(root, "apply_patch", {
      command: ["*** Begin Patch", ...paths, "*** End Patch"].join("\n"),
    });
    expect(registered(root, "Edit", { file_path: source })).toContain("no-restricted-globals");
    expect(patch([...first, "*** Update File: old.ts\n*** Move to: ../" + moved])).toContain(moved);
    expect(readFileSync(source, "utf8")).toBe(badRule);
    expect(patch(first)).toBe("");
    tree.write("scripts/fixable.ts", "debugger;");
    expect(registered(root, "MultiEdit", { file_path: "fixable.ts", edits: [] })).toContain("no-debugger");
    expect(readFileSync(join(root, "scripts/fixable.ts"), "utf8")).toBe("debugger;");
    expect(registered(root, "Write", { file_path: "task1.ts" })).toBe("");
  } finally { tree.cleanup(); }
  // Seven real commands one after the other, and each has the limit of its hook.
}, 30_000);

test("configured warnings reach the editor after errors, even in a large patch with unrelated files nearby", () => {
  const tree = createTree();
  try {
    const root = project(tree);
    tree.write("bunfig.toml", '[lint.rules]\n"no-console" = "warn"\n');
    tree.write("scripts/unrelated.ts", "debugger;");
    const content = 'console.log("one"); console.log("two"); console.log("three"); //' + "x".repeat(512 * 1024);
    tree.write("scripts/edited file.ts", content);
    const warnings = registered(root, "MultiEdit", { file_path: "edited file.ts", edits: [] });
    expect(warnings).toContain("no-console");
    expect(warnings).not.toContain("unrelated.ts");
    tree.write("scripts/last.test.ts", "debugger;");
    const mixed = registered(root, "apply_patch", {
      command: `*** Begin Patch\n*** Update File: edited file.ts\n@@\n+${content}\n*** Add File: last.test.ts\n+debugger;\n*** End Patch`,
    });
    const lines = mixed.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("last.test.ts");
    expect(lines[1]).toContain("no-console");
    expect(mixed).not.toContain("unrelated.ts");
  } finally { tree.cleanup(); }
});

test("lint for tests, scripts and rules precedes bounded runtime hints", async () => {
  const tree = createTree();
  try {
    const root = project(tree);
    const hints = Array.from({ length: 4 }, (_, i) => "function parse" + i + "(s: string) { try { return JSON.parse(s) } catch { return undefined } }");
    const paths = [tools + "core/hints.ts", tools + "tests/foo.test.ts", "scripts/test.ts", tools + "crew/rules/job.ts"];
    tree.write(paths[0]!, hints.join("\n"));
    for (const path of paths.slice(1)) tree.write(path, path.endsWith("job.ts") ? badRule : "debugger;");
    const command = ["*** Begin Patch", ...paths.map(path => "*** Add File: " + path + "\n+"), "*** End Patch"].join("\n");
    const response = await feedback(root, { cwd: root, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command } });
    const context = JSON.parse(response!).hookSpecificOutput.additionalContext;
    expect(context.split("\n")).toHaveLength(3);
    for (const path of paths.slice(1)) expect(context).toContain(path);
    expect(context.length).toBeLessThanOrEqual(1500);
  } finally { tree.cleanup(); }
});
