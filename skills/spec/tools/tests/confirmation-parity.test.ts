import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { table } from "./parity-table";
import { importScanner, testFilesUnder } from "./real-git/scan";

const tests = realpathSync(import.meta.dir);
const spec = join(tests, "../../../../docs/specs/codex-runtime-support");
const matrix = readFileSync(join(spec, "workflow-parity.md"), "utf8");

const contracts = [
  "Native installation and upgrades", "Aliases, project guidance and overrides", "Seven agents", "Hooks",
  "Ordinary sessions", "Shared identity and transition", "Cross-host handoff", "Launch and worker control", "Release drift",
];

test("each inventory row names its remaining installed verification", () => {
  const plan = readFileSync(join(spec, "pr-opening.md"), "utf8");
  const groups = new Set(table(plan, "Installed acceptance by group").flatMap(row => row[0]!.split(", ")));
  const cross = table(matrix, "Cross-mode contracts");
  expect(cross.map(row => row[0]).sort()).toEqual(contracts.slice().sort());
  for (const section of ["Public modes", "Command families", "Packaged personas and skills", "Hook registrations", "Cross-mode contracts"]) {
    for (const row of table(matrix, section)) {
      expect(row.length, row[0]).toBe(4);
      expect(row.every(Boolean), row[0]).toBeTrue();
      const listed = /^(?:Pending|Verified|Partial) ([A-Z](?:, [A-Z])*) · .+/.exec(row[3]!);
      expect(listed, row[0]).toBeTruthy();
      for (const group of listed![1]!.split(", ")) expect(groups.has(group), row[0]).toBeTrue();
    }
  }
});

test("private caller evidence links to the registered scenarios and their receipts", () => {
  const scanner = importScanner(tests);
  const collected = new Set(testFilesUnder(tests));
  const rows = table(matrix, "Private caller evidence");
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    const [id, suite, scenario, inputs, routine] = row;
    expect(row.length, id).toBe(8);
    expect(row.every(Boolean), id).toBeTrue();
    expect(inputs, id).toMatch(/^\d+( \/ \d+)*$/);
    expect(routine, id).toBe("0");
    const ref = new RegExp("^\\[([0-9a-f]{8})\\]\\((research/phase-" + id + "/[a-z0-9-]+-results.md)\\)$").exec(row[7]!);
    expect(ref, id).toBeTruthy();
    expect(readFileSync(join(spec, ref![2]!), "utf8").trim(), id).not.toBeEmpty();
    const entry = join(tests, suite + ".git.test.ts");
    expect(collected.has(entry), id).toBeTrue();
    expect(scanner.reaches(entry, [join(tests, scenario + ".ts")]), id).toBeTrue();
  }
});
