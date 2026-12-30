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
      SessionStart: [{ matcher: "startup|resume|compact", hooks: [script("hub-news")] }],
      UserPromptSubmit: [{ hooks: [script("hub-news")] }],
      PostToolUse: [{ matcher: RECORDED_TOOLS.join("|"), hooks: [script("spec-writes")] }],
      Stop: [{ hooks: [script("unsaved-work")] }],
    });
  });

  for (const event of ["PostToolUse", "Stop"] as const) {
    test(`${event} logs malformed JSON but stays silent without Bun or the plugin root`, () => {
      using dir = mkdtempDisposableSync(join(tmpdir(), "plugin-hooks-"));
      const command = plugin.hooks[event][0]!.hooks[0]!.command;
      const run = (stdin: string, env: Record<string, string> = {}) => systemRunner.run(["/bin/sh", "-c", command], {
        cwd: dir.path, stdin, env: { TMPDIR: dir.path, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, ...env },
      });

      expect(run("{}")).toEqual(silent);
      const tag = event === "PostToolUse" ? "spec-writes:" : UNSAVED_TAG;
      expect(run("not json")).toEqual({ code: 0, stdout: "", stderr: expect.stringMatching(new RegExp(`^${tag} .*JSON`, "i")) });
      expect(run("not json", { PATH: "" })).toEqual(silent);
      expect(run("not json", { CLAUDE_PLUGIN_ROOT: "" })).toEqual(silent);
    });
  }
});
