import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../../..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("ordinary entry points register no native discovery and Claude retains its interpolation", () => {
  for (const file of ["hooks/hooks.json", ".codex-plugin/plugin.json", ".claude-plugin/plugin.json"]) {
    expect(read(file)).not.toMatch(/codex\.ts|probe\.ts|thread\/loaded|tools\/spec\.ts|taxonomy\.md/);
  }
  const skill = read("skills/spec/SKILL.md");
  expect(skill).toContain("native-entry.md");
  expect(skill.indexOf("native-entry.md")).toBeLessThan(skill.indexOf("!`cat"));
  expect(skill).toContain('${CLAUDE_SKILL_DIR}/tools/spec.ts" context -');
  expect(skill).toContain("$ARGUMENTS\nSPEC_ARGS");
  const native = read("skills/spec/native-entry.md");
  expect(native).toContain("Ordinary chats run no bootstrap");
  expect(native).toContain("apply_patch");
  expect(native).toContain("spawn_agent");
  const status = "skills/spec/tools/runtime/codex/record-status.ts";
  expect(native).toContain(status + " record status");
  expect(read(status)).toContain("runRecordStatus");
  expect(native).toContain(status + " page summary");
  expect(read(status)).toContain("runPageSummary");
});
