import { expect, test } from "bun:test";
import { focusedTests, phaseTests } from "../../../../scripts/phase-tests";

test("a phase runs its edited units or the direct unit callers of changed code", () => {
  const index = {
    tests: new Set(["save.test.ts", "edit.test.ts", "save.git.test.ts", "indirect.test.ts"]),
    reverse: new Map([
      ["save.ts", new Set(["save.test.ts", "save.git.test.ts", "helper.ts"])],
      ["helper.ts", new Set(["indirect.test.ts"])],
      ["push.ts", new Set(["save.test.ts"])],
    ]),
  };
  expect(focusedTests(["save.ts", "edit.test.ts"], index)).toEqual(["edit.test.ts"]);
  expect(focusedTests(["save.ts", "push.ts", "save.git.test.ts"], index)).toEqual(["save.test.ts"]);
  expect(focusedTests(["deleted.test.ts"], index)).toEqual([]);
});

test("a guide missing from the import index still selects its checks alongside edited units", () => {
  const checks = ["commands-table", "skill-wiring", "workflow-parity"];
  const files = (...names: string[]) => names.map(name => `skills/spec/tools/tests/${name}.test.ts`).sort();
  const assets = files(...checks, "codex-candidate");
  const index = { tests: new Set([...assets, ...files("skill-send-wiring", "skill-close-wiring", "save")]), reverse: new Map() };
  const deleted = "skills/spec/references/tools/deleted.md";
  expect(focusedTests([deleted], index)).toEqual(assets);
  expect(focusedTests([deleted, ...files("save", "commands-table")], index)).toEqual([...assets, ...files("save")].sort());
  for (const path of ["oversee-crew.md", "references/crew/rotation.md", "references/worker.md"]) {
    expect(focusedTests(["skills/spec/" + path, ...files("save")], index)).toContain(files("crew-one-spec-wiring")[0]!);
  }
  expect(focusedTests(["skills/spec/references/send.md"], index)).toContain(files("skill-send-wiring")[0]!);
  expect(focusedTests(["skills/spec/references/ledger.md"], index)).toContain(files("skill-close-wiring")[0]!);
  expect(focusedTests(["skills/spec/prep.md"], index)).toEqual(files(...checks, "procedure-coverage", "skill-send-wiring", "skill-close-wiring"));
  expect(focusedTests(["skills/spec/tools/tests/fixtures/runtime-2.51.0/README.md"], index)).toEqual([]);
});

test("verification keeps architecture and the simulator with empty, config-only or unrelated selections", () => {
  const root = "skills/spec/tools/tests/";
  const suite = (name: string) => root + name + ".test.ts";
  const required = ["runtime-boundaries", "module-boundaries", "lint-boundaries", "one-way-out", "who-asks-git", "host-decisions",
    "contributor-hooks", "contributor-checks", "phase-tests",
    "packaged-imports", "workflow-parity", "crew-one-spec-wiring", "revision-hosts", "revision-review", "close-board", "cloud-batch", "real-git-allowlist", "simulator/crew"].map(suite);
  const smoke = ["playbook", "settings"].map(suite);
  const unrelated = suite("save");
  const index = { tests: new Set([...required, ...smoke, unrelated]), reverse: new Map() };
  for (const changed of [[], ["bunfig.toml"], [".codex/hooks.json"], [".claude/settings.json"], ["scripts/phase-tests.ts"], [unrelated], [suite("host-decisions")]]) {
    const focused = changed.some(path => index.tests.has(path)) ? changed : smoke;
    const expected = [...new Set([...required, ...focused])].sort();
    expect(phaseTests(changed, index).sort(), changed.join(", ")).toEqual(expected);
  }
});

test("a changed or deleted part of the review procedure always runs its delivery check", () => {
  const delivery = "skills/spec/tools/tests/workflow-parity.test.ts", save = "skills/spec/tools/tests/save.test.ts";
  const index = { tests: new Set([delivery, save]), reverse: new Map() };
  for (const path of ["skills/spec/review.md", "skills/spec/references/specialists.md", "skills/persona-council/SKILL.md"])
    for (const changed of [[path], [path, save]]) expect(phaseTests(changed, index), path).toContain(delivery);
});

test("a new entry, a changed pack or a changed landing runs the tests that notice it, also next to an edited test", () => {
  const suite = (name: string) => `skills/spec/tools/tests/${name}.test.ts`;
  const save = suite("save"), index = { tests: new Set([save]), reverse: new Map() };
  const cases = { "knip.jsonc": ["codex-recovery-assets"], "skills/spec/tools/runtime/package/candidate.ts": ["codex-recovery-assets"],
    "skills/spec/tools/commands/context.ts": ["context-inference", "context-pickup"], "skills/spec/tools/core/land-on-main.ts": ["published-coverage"] };
  for (const [path, names] of Object.entries(cases)) expect(phaseTests([path, save], index), path).toEqual(expect.arrayContaining(names.map(suite)));
});
