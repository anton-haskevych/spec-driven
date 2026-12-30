import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseFrontmatter } from "../core/frontmatter";
import { systemRunner } from "../core/run";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const PLUGIN_ROOT = join(SKILL_DIR, "..", "..");
const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");

test("SKILL.md runs edit hooks around writes and one process after each step", () => {
  const parsed = parseFrontmatter(skill);
  if (parsed.kind !== "ok") throw new Error("SKILL.md frontmatter does not parse");
  const matcher = "Write|Edit|MultiEdit";
  function script(name: string) {
    const path = `skills/spec/tools/hooks/${name}.ts`;
    expect(existsSync(join(PLUGIN_ROOT, path))).toBe(true);
    return expect.objectContaining({ type: "command", command: expect.stringContaining(`"$CLAUDE_PLUGIN_ROOT/${path}"`) });
  }

  expect(parsed.data.hooks).toEqual({
    PreToolUse: [{ matcher, hooks: [script("lesson-recall")] }],
    PostToolUse: [{ matcher, hooks: [script("spec-file-check")] }],
    PostToolBatch: [{ hooks: [script("after-step")] }],
  });
});

describe("SKILL.md context injection", () => {
  test("the real stdin entry gives the review opening before either taxonomy, leaving explicit context alone", () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), "spec-injection-"));
    writeFileSync(join(dir.path, "git"), "#!/bin/sh\necho 'not a git repository' >&2\nexit 128\n", { mode: 0o755 });
    const env = { HOME: dir.path, PATH: [dir.path, dirname(process.execPath), "/bin"].join(":"), SPEC_HUB: join(dir.path, "hub"), CLAUDE_SKILL_DIR: SKILL_DIR };
    const run = (cmd: string[]) => {
      const child = Bun.spawnSync(cmd, { cwd: dir.path, env });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      return child.stdout.toString().trim();
    };
    const blocks = [...skill.matchAll(/^!`([^`]+)`/gm)].map(match => match[1]!.replace("$ARGUMENTS", "review checkout"));
    const text = blocks.map(shell => run(["/bin/sh", "-c", shell])).join("\n");
    const opening = readFileSync(join(SKILL_DIR, "review.md"), "utf8").split("## Overview")[1]!.split("\n## ")[0]!.trim();
    expect(text.split(opening)).toHaveLength(2);
    for (const marker of [readFileSync(join(SKILL_DIR, "taxonomy.md"), "utf8").trim(), "No project taxonomy"]) {
      expect(text).toContain(marker);
      expect(text.indexOf(opening)).toBeLessThan(text.indexOf(marker));
    }
    expect(run([process.execPath, join(SKILL_DIR, "tools/spec.ts"), "context", "review", "checkout"])).toBe("");
    for (const guide of ["review.md", "references/specialists.md"]) expect(text).toContain(readFileSync(join(SKILL_DIR, guide), "utf8").trim());
    expect(text).toContain("- prior-art-reviewer → spec-driven:prior-art-reviewer");
    const override = join(realpathSync(dir.path), ".claude/agents/prior-art-reviewer.md");
    mkdirSync(dirname(override), { recursive: true });
    writeFileSync(override, "---\nname: prior-art-reviewer\n---\nKnow this shop.");
    expect(run(["/bin/sh", "-c", blocks[0]!])).toContain(`- prior-art-reviewer → prior-art-reviewer (this project's own, ${override})`);
    writeFileSync(override, "---\nname: somebody-else\n---\nWrong role.");
    const refused = run(["/bin/sh", "-c", blocks[0]!]);
    expect(refused).toContain("Cannot verify prior-art-reviewer");
    expect(refused).not.toContain("<procedure");
  });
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

      const probe = `bun() { printf '%s\\n' "$@"; cat; }\n${command}`;
      expect(systemRunner.run([...argv, probe], { cwd: dir.path })).toEqual({
        code: 0, stderr: "", stdout: `${dir.path}/tools/spec.ts\ncontext\n-\n${args}\n`,
      });
    });
  }
});
