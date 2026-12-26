import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as plans from "../plan/read-plans";
import * as graph from "../graph/nodes";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { issuesForWrittenFile } from "../hooks/spec-file-check";
import { formatIssues } from "../doctor/issue";
import { doctorCommand } from "../commands/doctor";
import type { Runner } from "../core/run";
import { createContextFixture } from "./context-fixture";
import { notARepoRunner, stubRunner } from "./stub-runner";

let fixture: ReturnType<typeof createContextFixture>;
beforeEach(() => { fixture = createContextFixture(); });
afterEach(() => fixture.cleanup());

const doctor = (args: string[], runner: Runner = notARepoRunner) => doctorCommand(fixture.project, args, runner);

test("explicit doctor file check uses the existing checker and observes invalid-edit correction", () => {
  const file = join(fixture.spec(), "ledger/gotcha-a.md");
  const command = ["checkout", "--file", "ledger/gotcha-a.md"];
  fixture.write("ledger/gotcha-a.md", "# invalid edit\n");
  const errors = issuesForWrittenFile(file, fixture.project, notARepoRunner);
  expect(errors.length).toBeGreaterThan(0);
  const result = doctor(command);
  expect(result).toContain(formatIssues(errors, fixture.project));
  expect(result).toContain("ledger entry has no frontmatter");
  fixture.write("ledger/gotcha-a.md", "---\nkind: gotcha\napplies-to: [phase 2]\ncreated: a\n---\n# Corrected\n");
  expect(doctor(command)).toBe("doctor: clean (1 file)");
  expect(doctor(["checkout"])).toBe("doctor: clean (1 spec)");
  expect(doctor([])).toBe("doctor: clean (1 spec)");
});

test("missing, directory, outside and symlinked-outside files never report clean", () => {
  writeFileSync(join(fixture.project, "outside.md"), "# Outside\n");
  symlinkSync(join(fixture.project, "outside.md"), join(fixture.spec(), "outside.md"));
  for (const file of ["missing.md", "ledger", "../../outside.md", "outside.md", "/missing"]) {
    const result = doctor(["checkout", "--file", file]);
    expect(result).toStartWith("doctor:");
    expect(result).not.toContain("doctor: clean");
  }
});

test("a file is found by its path in the spec, from the project's root or in full, alone and with others", () => {
  const inSpec = "phases/phase-1.md", fromRoot = "docs/specs/checkout/" + inSpec, full = join(fixture.spec(), inSpec);
  fixture.write(inSpec, "---\ngate: design\n---\n");
  for (const path of [inSpec, fromRoot, full]) expect(doctor(["checkout", "--file", path]), path).toContain("gate: design");
  fixture.write(inSpec, "# Fixed");
  for (const path of [inSpec, fromRoot, full]) expect(doctor(["checkout", "--file", path]), path).toBe("doctor: clean (1 file)");
  expect(doctor(batch(inSpec, fromRoot, full))).toStartWith("doctor: clean (3 files)");
});

test("a mistyped path says which file is missing and where paths start", () => {
  for (const path of ["phases/phase-9.md", "docs/specs/checkout/phases/phase-9.md"]) {
    const said = doctor(["checkout", "--file", path]);
    for (const part of [path, "missing", "docs/specs/checkout/"]) expect(said).toContain(part);
  }
});

function batch(...paths: string[]) {
  return ["checkout", ...paths.flatMap(path => ["--file", path])];
}

test("a batch reports distinct paths in order and checks both sides of a missing file again after repair", () => {
  const one = "phases/phase-1.md", two = "phases/phase-2.md";
  fixture.write(one, "---\ngate: design\n---\n");
  fixture.write(two, "---\ncode: invalid\n---\n");
  const command = batch("CLAUDE.md", one, "missing.md", two, one, "./CLAUDE.md");
  const report = doctor(command);
  expect(report).toContain("5 files");
  expect(report).toContain("2 errors, 1 warnings");
  expect(report).toMatch(/CLAUDE\.md.*clean.*phase-1\.md.*gate: design.*missing\.md.*missing.*phase-2\.md.*code must be.*\.\/CLAUDE\.md.*clean/s);
  fixture.write(one, "# Fixed");
  fixture.write(two, "# Fixed");
  fixture.write("missing.md", "# Found");
  expect(doctor(command)).toStartWith("doctor: clean (5 files)");
});

test("batch containment rejects escapes without hiding valid paths or accepting incomplete pairs", () => {
  writeFileSync(join(fixture.project, "outside.md"), "# Outside");
  symlinkSync(join(fixture.project, "outside.md"), join(fixture.spec(), "link.md"));
  const command = batch("link.md", "../../../outside.md", "ledger", "CLAUDE.md");
  const report = doctor(command);
  expect(report).toContain("3 errors");
  expect(report).toMatch(/link\.md.*inside.*outside\.md.*inside.*ledger.*existing file.*CLAUDE\.md.*clean/s);
  expect(doctor([...command, "--file"])).toStartWith("usage:");
});

test("guide links see frozen files while both phases see one board graph and their own HEAD", () => {
  fixture.write("../alpha/CLAUDE.md", "# Alpha");
  fixture.write("../alpha/progress.md", "# Frozen");
  fixture.write("CLAUDE.md", "---\nstatus: active\ncreated: a\nupdated: b\nneeds: [alpha#1]\n---\n");
  const view = viewOf({
    ...joinedDocs("alpha", [phaseDoc()]),
    ...joinedDocs("checkout", [phaseDoc({ needs: ["alpha#1"] }), phaseDoc({ id: "2", needs: ["alpha#2"] })]),
  });
  const read = spyOn(plans, "readLocalPlans").mockReturnValue(plans.planSourceOf({ kind: "read", live: true, view }));
  const nodes = spyOn(graph, "loadNodes");
  const runner = stubRunner([
    [["git", "show", "HEAD:./phase-1.md"], { stdout: "- [x] done\n" }],
    [["git", "show", "HEAD:./phase-2.md"], { stdout: "# Empty\n" }],
  ]);
  try {
    const report = doctor(batch("CLAUDE.md", "phases/phase-1.md", "phases/phase-2.md"), runner);
    expect(report).toContain("alpha has no phase 1");
    expect(report).toContain("phase-1.md: clean");
    expect(report).toContain("needs alpha#2");
    expect(report).toContain("checkboxes live in the record");
    expect(read).toHaveBeenCalledTimes(1);
    expect(nodes).toHaveBeenCalledTimes(2);
  } finally {
    nodes.mockRestore();
    read.mockRestore();
  }
});
