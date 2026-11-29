import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord, parseFrontmatter } from "../core/frontmatter";
import { CONTEXT_TAG } from "../hooks/context-budget";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const PLUGIN_ROOT = join(SKILL_DIR, "..", "..");
const SCRIPT_PATH = /"(\$CLAUDE_PLUGIN_ROOT|\$\{CLAUDE_SKILL_DIR\})\/([^"]+\.ts)"/;
const SHELLS = ["sh", "zsh"].filter((shell) => Bun.which(shell));

function contextInjection(): string {
  const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
  return /!`([^`]*"\$\{CLAUDE_SKILL_DIR\}\/tools\/spec\.ts" context [^`]*)`/.exec(skill)?.[1] ?? "missing";
}

function hookCommands(): string[] {
  const parsed = parseFrontmatter(readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8"));
  if (parsed.kind !== "ok") throw new Error("SKILL.md frontmatter does not parse");
  return collectCommands(parsed.data.hooks);
}

function collectCommands(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectCommands);
  if (!isRecord(value)) return [];
  const own = typeof value.command === "string" ? [value.command] : [];
  return [...own, ...Object.values(value).flatMap(collectCommands)];
}

describe("SKILL.md hook wiring", () => {
  test("declares the PreToolUse hooks (lesson recall, plan changed) and the PostToolUse spec-file check and context budget", () => {
    expect(hookCommands().map((command) => SCRIPT_PATH.exec(command)?.[2])).toEqual([
      "skills/spec/tools/hooks/lesson-recall.ts",
      "skills/spec/tools/hooks/plan-changed.ts",
      "skills/spec/tools/hooks/spec-file-check.ts",
      "skills/spec/tools/hooks/context-budget.ts",
    ]);
  });

  test("the context budget runs after every tool, and its message is the stopping rule's signal", () => {
    const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
    const execute = readFileSync(join(SKILL_DIR, "execute.md"), "utf8");
    const parsed = parseFrontmatter(skill);
    const postToolUse = parsed.kind === "ok" && isRecord(parsed.data.hooks) ? parsed.data.hooks.PostToolUse : undefined;
    const entry = Array.isArray(postToolUse) ? postToolUse.find((item) => collectCommands(item).some((command) => command.includes("context-budget.ts"))) : undefined;
    expect(isRecord(entry) ? entry.matcher : undefined).toBe("*");

    const tag = `\`${CONTEXT_TAG}\``;
    expect(skill.slice(skill.indexOf("## Session lifecycle"), skill.indexOf("## Tools"))).toContain(tag);
    expect(skill).toContain("`--resume`");
    const stoppingRule = execute.slice(execute.indexOf("## 8."), execute.indexOf("## 9."));
    expect(stoppingRule).toContain(tag);
    expect(stoppingRule).not.toContain("cannot measure your own token usage");
  });

  test("hook commands use CLAUDE_PLUGIN_ROOT, because CLAUDE_SKILL_DIR is empty inside hooks", () => {
    for (const command of hookCommands()) {
      const match = SCRIPT_PATH.exec(command);
      expect(match?.[1]).toBe("$CLAUDE_PLUGIN_ROOT");
      expect(existsSync(join(PLUGIN_ROOT, match?.[2] ?? "missing"))).toBe(true);
    }
  });

  test("the context-pack injection points at a real script", () => {
    const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
    const injected = /!`[^`]*"\$\{CLAUDE_SKILL_DIR\}\/([^"]+\.ts)"[^`]*`/.exec(skill)?.[1];
    expect(existsSync(join(SKILL_DIR, injected ?? "missing"))).toBe(true);
  });

  test("the context-pack injection keeps its here-document out of && and || lists, which a worktree-isolated session refuses", () => {
    const injection = contextInjection();
    expect(injection).not.toMatch(/&&|\|\|/);
    expect(injection).toMatch(/<<'SPEC_ARGS'\n/);
  });

  test.each(SHELLS)("%s without bun prints nothing and exits 0, so the skill still loads", (shell) => {
    const noBunDir = mkdtempSync(join(tmpdir(), "spec-no-bun-"));
    const command = contextInjection().replaceAll("${CLAUDE_SKILL_DIR}", noBunDir).replace("$ARGUMENTS", "status");

    const result = Bun.spawnSync([Bun.which(shell) ?? shell, "-c", command], { cwd: noBunDir, env: { PATH: noBunDir } });

    expect(result.stderr.toString()).toBe("");
    expect(result.stdout.toString()).toBe("");
    expect(result.exitCode).toBe(0);
  });

  test.each(SHELLS)("%s passes free-text arguments through verbatim", (shell) => {
    const injection = contextInjection();
    const fakeSkillDir = mkdtempSync(join(tmpdir(), "spec-skill-"));
    mkdirSync(join(fakeSkillDir, "tools"));
    writeFileSync(join(fakeSkillDir, "tools", "spec.ts"), "console.log(JSON.stringify([...Bun.argv.slice(2), await Bun.stdin.text()]));");
    const args = "prep\n\nlet's go \"quoted\" $HOME $(touch pwned)";
    const command = injection.replaceAll("${CLAUDE_SKILL_DIR}", fakeSkillDir).replace("$ARGUMENTS", args);

    const result = Bun.spawnSync([shell, "-c", command], { cwd: fakeSkillDir });

    expect(result.stderr.toString()).toBe("");
    expect(JSON.parse(result.stdout.toString())).toEqual(["context", "-", `${args}\n`]);
    expect(existsSync(join(fakeSkillDir, "pwned"))).toBe(false);
  });
});
