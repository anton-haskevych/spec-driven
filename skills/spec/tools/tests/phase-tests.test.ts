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
