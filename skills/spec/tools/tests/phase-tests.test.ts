import { expect, test } from "bun:test";
import { phaseTests } from "../../../../scripts/phase-tests";

test("a phase runs its edited units or the direct unit callers of changed code", () => {
  const index = {
    tests: new Set(["save.test.ts", "edit.test.ts", "save.git.test.ts", "indirect.test.ts"]),
    reverse: new Map([
      ["save.ts", new Set(["save.test.ts", "save.git.test.ts", "helper.ts"])],
      ["helper.ts", new Set(["indirect.test.ts"])],
      ["push.ts", new Set(["save.test.ts"])],
    ]),
  };
  expect(phaseTests(["save.ts", "edit.test.ts"], index)).toEqual(["edit.test.ts"]);
  expect(phaseTests(["save.ts", "push.ts", "save.git.test.ts"], index)).toEqual(["save.test.ts"]);
  expect(phaseTests(["deleted.test.ts"], index)).toEqual([]);
});

test("a guide missing from the import index still selects its checks alongside edited units", () => {
  const checks = ["commands-table", "skill-wiring", "workflow-parity"];
  const files = (...names: string[]) => names.map(name => `skills/spec/tools/tests/${name}.test.ts`).sort();
  const assets = files(...checks, "codex-candidate");
  const index = { tests: new Set([...assets, ...files("skill-send-wiring", "skill-close-wiring", "save")]), reverse: new Map() };
  const deleted = "skills/spec/references/tools/deleted.md";
  expect(phaseTests([deleted], index)).toEqual(assets);
  expect(phaseTests([deleted, ...files("save", "commands-table")], index)).toEqual([...assets, ...files("save")].sort());
  for (const path of ["oversee-crew.md", "references/crew/rotation.md", "references/worker.md"]) {
    expect(phaseTests(["skills/spec/" + path, ...files("save")], index)).toContain(files("crew-one-spec-wiring")[0]!);
  }
  expect(phaseTests(["skills/spec/references/send.md"], index)).toContain(files("skill-send-wiring")[0]!);
  expect(phaseTests(["skills/spec/references/ledger.md"], index)).toContain(files("skill-close-wiring")[0]!);
  expect(phaseTests(["skills/spec/prep.md"], index)).toEqual(files(...checks, "skill-send-wiring", "skill-close-wiring"));
  expect(phaseTests(["skills/spec/tools/tests/fixtures/runtime-2.51.0/README.md"], index)).toEqual([]);
});
