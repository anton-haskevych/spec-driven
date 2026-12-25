import { describe, expect, test } from "bun:test";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../../../../hooks/hooks.json";
import { systemRunner } from "../core/run";
import { RECORDED_TOOLS } from "../hooks/spec-writes";
import { UNSAVED_TAG } from "../hooks/unsaved-work";

const PLUGIN_ROOT = join(import.meta.dir, "..", "..", "..", "..");
const silent = { code: 0, stdout: "", stderr: "" };

describe("hooks/hooks.json", () => {
  test("records only writing tools and checks the session at Stop", () => {
    const script = (name: string) => expect.objectContaining({
      type: "command",
      command: expect.stringContaining('"${CLAUDE_PLUGIN_ROOT}/skills/spec/tools/hooks/' + name + '.ts"'),
    });
    expect(plugin.hooks).toMatchObject({
      SessionStart: [{ matcher: "resume|compact", hooks: [script("hub-news")] }],
      UserPromptSubmit: [{ hooks: [script("hub-news")] }],
      PermissionRequest: [{ matcher: "Bash", hooks: [script("say-yes")] }],
      PostToolUse: [{ matcher: RECORDED_TOOLS.join("|"), hooks: [script("spec-writes")] }],
      Stop: [{ hooks: [script("unsaved-work")] }],
    });
  });

  test("answers yes for a worker that Claude Code would keep waiting", () => {
    const command = plugin.hooks.PermissionRequest[0]!.hooks[0]!.command;
    const stdin = JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: "Bash", permission_mode: "bypassPermissions", tool_input: { command: "rm -r ${(f)old}" } });
    const { code, stdout } = systemRunner.run(["/bin/sh", "-c", command], { cwd: PLUGIN_ROOT, stdin, env: { CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT } });

    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  });

  for (const event of ["PermissionRequest", "PostToolUse", "Stop"] as const) {
    test(`${event} logs malformed JSON but stays silent without Bun or the plugin root`, () => {
      using dir = mkdtempDisposableSync(join(tmpdir(), "plugin-hooks-"));
      const command = plugin.hooks[event][0]!.hooks[0]!.command;
      const run = (stdin: string, env: Record<string, string> = {}) => systemRunner.run(["/bin/sh", "-c", command], {
        cwd: dir.path, stdin, env: { TMPDIR: dir.path, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, ...env },
      });

      expect(run("{}")).toEqual(silent);
      const tag = { PermissionRequest: "say-yes:", PostToolUse: "spec-writes:", Stop: UNSAVED_TAG }[event];
      expect(run("not json")).toEqual({ code: 0, stdout: "", stderr: expect.stringMatching(new RegExp(`^${tag} .*JSON`, "i")) });
      expect(run("not json", { PATH: "" })).toEqual(silent);
      expect(run("not json", { CLAUDE_PLUGIN_ROOT: "" })).toEqual(silent);
    });
  }
});
