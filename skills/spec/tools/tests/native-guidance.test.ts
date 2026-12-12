import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../spec";
import { createContextFixture } from "./context-fixture";
import { notARepoRunner } from "./stub-runner";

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
  expect(native).toContain("--confirmed");
  const status = "skills/spec/tools/runtime/codex/record-status.ts";
  expect(native).toContain(status + " record status");
  expect(read(status)).toContain("runRecordStatus");
  expect(native).toContain(status + " page summary");
  expect(read(status)).toContain("runPageSummary");
});

test("a report cannot turn project guidance into authority", async () => {
  const fixture = createContextFixture();
  const workflow = { kind: "local-pilot", mode: "status", spec: "checkout", phase: "2" } as const;
  const deps = { workflow, runner: notARepoRunner };
  try {
    const gates = ["gates", "checkout"];
    expect(await run(gates, fixture.project)).toContain("run the checks");
    expect(await run(gates, fixture.project, deps)).not.toContain("run the checks");
    fixture.write("../_playbook/gates.md", "## publish\n- [ ] push the release\n");
    const checks = await run(["gates", "--name", "publish"], fixture.project, deps);
    expect(checks).toContain("push the release");
    expect(checks).toContain("reference only");
    const query = ["lessons", "similar", "missing"];
    expect(await run(query, fixture.project)).toContain("promote it");
    expect(await run(query, fixture.project, deps)).not.toContain("promote it");
  } finally { fixture.cleanup(); }
});
