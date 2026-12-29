import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PHASE_USAGE } from "../commands/phase";
import { COMMANDS, run, USAGE } from "../dispatch";
import { instructionFiles } from "./instructions";

function unknownCommands(text: string) {
  const unknown: string[] = [];
  for (const [, name] of text.matchAll(/(?:tools\/|`)spec\.ts["']?\s+([a-z][\w-]*)/g)) {
    if (name && !Object.hasOwn(COMMANDS, name)) unknown.push(name);
  }
  for (const [, actions] of text.matchAll(/(?:spec\.ts["']?\s+|`)phase ([a-z][\w|-]*)/g)) {
    for (const action of actions!.split("|")) {
      if (!PHASE_USAGE.includes(`phase ${action} `)) unknown.push("phase " + action);
    }
  }
  return unknown;
}

describe("spec.ts command table", () => {
  test("every command has usage text that starts with its name", () => {
    for (const [name, command] of Object.entries(COMMANDS)) {
      expect(command.usage.startsWith(name)).toBe(true);
    }
  });

  test("USAGE lists every command", () => {
    for (const command of Object.values(COMMANDS)) expect(USAGE).toContain(command.usage);
  });

  test("an unknown or missing command prints USAGE", async () => {
    expect(await run(["nope"], "/nowhere")).toBe(USAGE);
    expect(await run([], "/nowhere")).toBe(USAGE);
    expect(await run(["toString"], "/nowhere")).toBe(USAGE);
  });

  test("every spec.ts command and phase action in the guides exists", () => {
    for (const file of instructionFiles()) {
      const text = readFileSync(join(import.meta.dir, "../../../..", file), "utf8");
      expect(unknownCommands(text), file).toEqual([]);
    }
  });

  test("a quoted command and later phase alternatives are checked independently", () => {
    const text = 'bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" missing\n`spec.ts phase tick|oops|move`';
    expect(unknownCommands(text)).toEqual(["missing", "phase oops"]);
  });
});
