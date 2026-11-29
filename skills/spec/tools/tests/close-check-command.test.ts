import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeCheckReport, CLOSE_CHECK_USAGE } from "../commands/close-check";
import { stubRunner } from "./stub-runner";

const project = mkdtempSync(join(tmpdir(), "close-check-"));
mkdirSync(join(project, "docs", "specs", "x"), { recursive: true });
writeFileSync(join(project, "docs", "specs", "x", "CLAUDE.md"), "# x\n");
afterAll(() => rmSync(project, { recursive: true, force: true }));

describe("closeCheckReport", () => {
  test("refuses a missing spec name, an extra word or an unknown flag with the usage", () => {
    for (const args of [[], ["x", "y"], ["x", "--nope"]]) expect(closeCheckReport(project, args, stubRunner([]))).toBe(`usage: ${CLOSE_CHECK_USAGE}`);
  });

  test("refuses a spec that isn't here", () => {
    expect(closeCheckReport(project, ["nope"], stubRunner([]))).toBe("close-check: no spec named nope");
  });

  test("refuses a detached HEAD before reading anything else", () => {
    const runner = stubRunner([[["git", "symbolic-ref"], { code: 1 }]]);
    expect(closeCheckReport(project, ["x"], runner)).toBe("close-check: detached HEAD — check out a branch first");
    expect(runner.calls).toHaveLength(1);
  });
});
