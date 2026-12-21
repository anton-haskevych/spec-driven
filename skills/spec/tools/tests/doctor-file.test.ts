import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as plans from "../plan/read-plans";
import * as graph from "../graph/nodes";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { issuesForWrittenFile } from "../hooks/spec-file-check";
import { formatIssues } from "../doctor/issue";
import { run } from "../spec";
import { createContextFixture } from "./context-fixture";
import { notARepoRunner, stubRunner } from "./stub-runner";

const NO_REPO = { runner: notARepoRunner };

let fixture: ReturnType<typeof createContextFixture>;
beforeEach(() => { fixture = createContextFixture(); });
afterEach(() => fixture.cleanup());

test("explicit doctor file check uses the existing checker and observes invalid-edit correction", async () => {
  const file = join(fixture.spec(), "ledger/gotcha-a.md");
  const command = ["doctor", "checkout", "--file", "ledger/gotcha-a.md"];
  fixture.write("ledger/gotcha-a.md", "# invalid edit\n");
  const errors = issuesForWrittenFile(file, fixture.project, notARepoRunner);
  expect(errors.length).toBeGreaterThan(0);
  const result = await run(command, fixture.project, NO_REPO);
  expect(result).toContain(formatIssues(errors, fixture.project));
  expect(result).toContain("ledger entry has no frontmatter");
  fixture.write("ledger/gotcha-a.md", "---\nkind: gotcha\napplies-to: [phase 2]\ncreated: a\n---\n# Corrected\n");
  expect(await run(command, fixture.project, NO_REPO)).toBe("doctor: clean (1 file)");
  expect(await run(["doctor", "checkout"], fixture.project, NO_REPO)).toBe("doctor: clean (1 spec)");
});

test("missing, directory, outside and symlinked-outside files never report clean", async () => {
  writeFileSync(join(fixture.project, "outside.md"), "# Outside\n");
  symlinkSync(join(fixture.project, "outside.md"), join(fixture.spec(), "outside.md"));
  for (const file of ["missing.md", "ledger", "../../outside.md", "outside.md", "/missing"]) {
    const result = await run(["doctor", "checkout", "--file", file], fixture.project, NO_REPO);
    expect(result).toStartWith("doctor:");
    expect(result).not.toContain("doctor: clean");
  }
});

test("pilot permits only its named file-check command; default Claude doctor stays unchanged", async () => {
  const workflow = { kind: "local-pilot", mode: "execute", spec: "checkout", phase: "2" } as const;
  expect(await run(["doctor", "checkout", "--file", "CLAUDE.md"], fixture.project, { workflow, runner: notARepoRunner })).toBe("doctor: clean (1 file)");
  expect(await run(["doctor", "other", "--file", "CLAUDE.md"], fixture.project, { workflow, runner: notARepoRunner })).toContain("unavailable in local-pilot");
  expect(await run(["doctor", "checkout", "--file"], fixture.project, { workflow, runner: notARepoRunner })).toContain("unavailable in local-pilot");
  expect(await run(["doctor"], fixture.project, NO_REPO)).toBe("doctor: clean (1 spec)");
});

function batch(...paths: string[]) {
  return ["doctor", "checkout", ...paths.flatMap(path => ["--file", path])];
}

test("a batch reports distinct paths in order and checks both sides of a missing file again after repair", async () => {
  const one = "phases/phase-1.md", two = "phases/phase-2.md";
  fixture.write(one, "---\ngate: design\n---\n");
  fixture.write(two, "---\ncode: invalid\n---\n");
  const command = batch("CLAUDE.md", one, "missing.md", two, one, "./CLAUDE.md");
  const report = await run(command, fixture.project, NO_REPO);
  expect(report).toContain("5 files");
  expect(report).toContain("2 errors, 1 warnings");
  expect(report).toMatch(/CLAUDE\.md.*clean.*phase-1\.md.*gate: design.*missing\.md.*missing.*phase-2\.md.*code must be.*\.\/CLAUDE\.md.*clean/s);
  fixture.write(one, "# Fixed");
  fixture.write(two, "# Fixed");
  fixture.write("missing.md", "# Found");
  expect(await run(command, fixture.project, NO_REPO)).toStartWith("doctor: clean (5 files)");
});

test("batch containment rejects escapes without hiding valid paths or accepting incomplete pairs", async () => {
  writeFileSync(join(fixture.project, "outside.md"), "# Outside");
  symlinkSync(join(fixture.project, "outside.md"), join(fixture.spec(), "link.md"));
  const command = batch("link.md", "../../../outside.md", "ledger", "CLAUDE.md");
  const report = await run(command, fixture.project, NO_REPO);
  expect(report).toContain("3 errors");
  expect(report).toMatch(/link\.md.*inside.*outside\.md.*inside.*ledger.*existing file.*CLAUDE\.md.*clean/s);
  expect(await run([...command, "--file"], fixture.project, NO_REPO)).toStartWith("usage:");
  const workflow = { kind: "local-pilot", mode: "execute", spec: "checkout", phase: "2" } as const;
  expect(await run(command, fixture.project, { ...NO_REPO, workflow })).toContain("unavailable in local-pilot");
});

test("guide links see frozen files while both phases see one board graph and their own HEAD", async () => {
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
    const report = await run(batch("CLAUDE.md", "phases/phase-1.md", "phases/phase-2.md"), fixture.project, { runner });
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
