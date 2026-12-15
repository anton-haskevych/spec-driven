import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter } from "../core/frontmatter";
import { systemRunner } from "../core/run";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const PLUGIN_ROOT = join(SKILL_DIR, "..", "..");
const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");

test("SKILL.md runs edit hooks around writes and the context budget after every tool", () => {
  const parsed = parseFrontmatter(skill);
  if (parsed.kind !== "ok") throw new Error("SKILL.md frontmatter does not parse");
  const matcher = "Write|Edit|MultiEdit";
  function script(name: string) {
    const path = `skills/spec/tools/hooks/${name}.ts`;
    expect(existsSync(join(PLUGIN_ROOT, path))).toBe(true);
    return expect.objectContaining({ type: "command", command: expect.stringContaining(`"$CLAUDE_PLUGIN_ROOT/${path}"`) });
  }

  expect(parsed.data.hooks).toEqual({
    PreToolUse: [{ matcher, hooks: [script("lesson-recall"), script("plan-changed")] }],
    PostToolUse: [{ matcher, hooks: [script("spec-file-check")] }, { matcher: "*", hooks: [script("context-budget")] }],
  });
});

describe("SKILL.md context injection", () => {
  const injection = /!`([^`]*"\$\{CLAUDE_SKILL_DIR\}\/tools\/spec\.ts" context [^`]*)`/.exec(skill)?.[1];
  if (!injection) throw new Error("Missing spec.ts context injection");

  test("calls a real script without a shell list that worktree isolation rejects", () => {
    expect(existsSync(join(SKILL_DIR, "tools/spec.ts"))).toBe(true);
    expect(injection).not.toMatch(/&&|\|\|/);
  });

  for (const shell of ["/bin/sh", Bun.which("zsh")]) {
    if (!shell) continue;
    test(`${shell} loads without Bun and passes free text verbatim when Bun is available`, () => {
      using dir = mkdtempDisposableSync(join(tmpdir(), "spec-skill-"));
      const args = "prep\n\nlet's go \"quoted\" $HOME $(echo expanded)";
      const command = injection.replaceAll("${CLAUDE_SKILL_DIR}", dir.path).replace("$ARGUMENTS", args);
      const argv = shell === "/bin/sh" ? [shell, "-c"] : [shell, "-f", "-c"];
      expect(systemRunner.run([...argv, command], { cwd: dir.path, env: { PATH: "" } })).toEqual({ code: 0, stdout: "", stderr: "" });

      // Stand in for Bun and echo the arguments and stdin the shell actually passed.
      const probe = `bun() { printf '%s\\n' "$@"; cat; }\n${command}`;
      expect(systemRunner.run([...argv, probe], { cwd: dir.path })).toEqual({
        code: 0, stderr: "", stdout: `${dir.path}/tools/spec.ts\ncontext\n-\n${args}\n`,
      });
    });
  }
});
