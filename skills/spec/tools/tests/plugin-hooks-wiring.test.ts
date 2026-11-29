import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { RECORDED_TOOLS } from "../hooks/spec-writes";

const PLUGIN_ROOT = join(import.meta.dir, "..", "..", "..", "..");
const SCRIPT_PATH = /"\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+\.ts)"/;

interface HookEntry {
  matcher?: string;
  commands: string[];
}

function pluginHooks(): Record<string, HookEntry[]> {
  const parsed: unknown = JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8"));
  if (!isRecord(parsed) || !isRecord(parsed.hooks)) throw new Error("hooks/hooks.json has no hooks object");
  return Object.fromEntries(Object.entries(parsed.hooks).map(([event, entries]) => [event, (Array.isArray(entries) ? entries : []).map(entryOf)]));
}

function entryOf(entry: unknown): HookEntry {
  if (!isRecord(entry) || !Array.isArray(entry.hooks)) throw new Error("a hooks.json entry has no hooks list");
  const commands = entry.hooks.map((hook) => (isRecord(hook) && typeof hook.command === "string" ? hook.command : ""));
  return typeof entry.matcher === "string" ? { matcher: entry.matcher, commands } : { commands };
}

describe("hooks/hooks.json (every session, with or without /spec)", () => {
  test("records spec-doc writes after the writing tools and checks them at Stop, nothing else", () => {
    const hooks = pluginHooks();
    const scripts = (entries: HookEntry[] = []) => entries.flatMap(({ commands }) => commands.map((command) => SCRIPT_PATH.exec(command)?.[1]));
    expect(Object.keys(hooks).sort()).toEqual(["PostToolUse", "Stop"]);
    expect(hooks.PostToolUse?.map(({ matcher }) => matcher)).toEqual([RECORDED_TOOLS.join("|")]);
    expect(scripts(hooks.PostToolUse)).toEqual(["skills/spec/tools/hooks/spec-writes.ts"]);
    expect(scripts(hooks.Stop)).toEqual(["skills/spec/tools/hooks/unsaved-work.ts"]);
  });

  test("each command names a script that exists, through ${CLAUDE_PLUGIN_ROOT}", () => {
    for (const command of Object.values(pluginHooks()).flat().flatMap(({ commands }) => commands)) {
      const script = SCRIPT_PATH.exec(command)?.[1];
      expect(script).toBeDefined();
      expect(existsSync(join(PLUGIN_ROOT, script ?? "missing"))).toBe(true);
    }
  });

  test("SKILL.md's Tools and the README describe both hooks", () => {
    const skill = readFileSync(join(PLUGIN_ROOT, "skills", "spec", "SKILL.md"), "utf8");
    const tools = skill.slice(skill.indexOf("## Tools"), skill.indexOf("## Plan changes"));
    const readme = readFileSync(join(PLUGIN_ROOT, "README.md"), "utf8");
    for (const script of ["hooks/spec-writes.ts", "hooks/unsaved-work.ts"]) expect(tools).toContain(script);
    expect(readme).toContain("`hooks/hooks.json`");
    expect(readme).not.toContain("other sessions get no hooks");
  });

  describe("run as Claude Code runs them", () => {
    let dir: string;
    beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "plugin-hooks-"))));
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    test("an empty or broken payload exits 0 with no output, and without bun or the root they do nothing", () => {
      for (const command of Object.values(pluginHooks()).flat().flatMap(({ commands }) => commands)) {
        for (const [stdin, env] of [["{}", { CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT }], ["not json", { CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT }], ["{}", { CLAUDE_PLUGIN_ROOT: "" }]] as const) {
          const run = Bun.spawnSync(["sh", "-c", command], { cwd: dir, stdin: Buffer.from(stdin), env: { ...process.env, ...env, TMPDIR: dir } });
          const seen = { code: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() };
          expect({ command, stdin, ...seen }).toEqual({ command, stdin, code: 0, stdout: "", stderr: stdin === "not json" ? seen.stderr : "" });
        }
      }
    });
  });
});
