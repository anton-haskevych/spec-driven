import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, statSync, unlinkSync } from "node:fs";
import type { Assignment } from "../crew/assignment";
import { contextPack } from "../commands/context";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { FIELDS_LAYOUT } from "../record/layout";
import { contextDeps, createContextFixture } from "./context-fixture";
import { stubRunner } from "./stub-runner";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { phaseDoc, specDoc, task } from "./record-factories";

let fixture: ReturnType<typeof createContextFixture>;
const name = "checkout";
const first = "- [ ] Phase 1 — First → `phases/phase-1.md`\n";
const second = "- [ ] Phase 2 — Second → `phases/phase-2.md`\n";

beforeEach(() => {
  fixture = createContextFixture();
  fixture.write("design.md", "# Design");
  fixture.write("technical.md", "# Technical");
  fixture.write("progress.md", first + second);
  fixture.write("phases/phase-1.md", "---\nneeds: []\n---\n- [ ] neighbor task\n");
  fixture.write("phases/phase-2.md", "---\nneeds: []\n---\n- [ ] chosen task\n");
});
afterEach(() => fixture.cleanup());

function load(hint?: string, deps = contextDeps()) {
  return contextPack(fixture.project, { mode: "execute", name, hint }, deps);
}

test("removing the suggested phase stops assent while an automatic pick can still run", async () => {
  const orientation = await contextPack(fixture.project, { mode: "resume", name }, contextDeps());
  expect(orientation).toContain("Next chunk: Phase 1");
  fixture.write("progress.md", second);
  const bound = await load("phase 1");
  expect(bound).toContain("Stop: no Phase 1 in checkout");
  expect(bound).not.toContain("Picked:");
  expect(bound).not.toContain("chosen task");
  expect(await load("next")).toContain("Picked: Phase 2");
});

test("an ambiguous phase cannot pick either spelling", async () => {
  fixture.write("progress.md", first.replace("1 —", "2a —") + second.replace("2 —", "2A —"));
  expect(await load("2a")).toContain("Stop: ambiguous Phase 2a");
});

test("a new dependency blocks the bound phase without making it uninspectable", async () => {
  fixture.write("phases/phase-2.md", "---\nneeds: [1]\n---\n- [ ] chosen task\n");
  const pack = await load("2");
  expect(pack).toContain("Stop execution: Phase 2 is waiting");
  expect(pack).toContain("needs 1");
  expect(pack).toContain("chosen task");
  expect(pack).not.toContain("neighbor task");
});

test("completion leaves the chosen phase available for inspection only", async () => {
  fixture.write("progress.md", first + second.replace("[ ]", "[x]"));
  fixture.write("phases/phase-2.md", "- [x] chosen task\n");
  const pack = await load("2");
  expect(pack).toContain("Stop execution: Phase 2 is complete");
  expect(pack).toContain("chosen task");
  expect(pack).not.toContain("neighbor task");
});

test.each(["paused", "abandoned", "good-enough", "done"])("open tasks grant no automatic start when status is %s", async (status) => {
  fixture.write("CLAUDE.md", `---\nstatus: ${status}\n---\n# Checkout\n`);
  const orientation = await contextPack(fixture.project, { mode: "resume", name }, contextDeps());
  expect(orientation).toContain(`Stop execution: spec is ${status}`);
  expect(orientation).not.toContain("Next chunk:");
  const pack = await load("2");
  expect(pack).toContain(`Stop execution: spec is ${status}`);
  expect(pack).toContain("chosen task");
});

test("a status-only record edit overrides the active guide even at the same plan version", async () => {
  fixture.write("../_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  const record = fakeRecord();
  const deps = contextDeps({ seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const spec = specDoc({ layout: FIELDS_LAYOUT, phases: ["2"], status: "active" });
  seedRecord(record, {
    [specDocPath(name)]: spec,
    [phaseDocPath(name, "2")]: phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "live task" })] }),
  });
  const before = await contextPack(fixture.project, { mode: "resume", name }, deps);
  expect(before).toContain("Next chunk: Phase 2");
  expect(before).toContain("live task");
  seedRecord(record, { [specDocPath(name)]: { ...spec, status: "paused" } });
  const refreshed = await load("2", deps);
  expect(refreshed).toContain("Board: live · plan v1");
  expect(refreshed).toContain("status: active");
  expect(refreshed).toContain("Stop execution: spec is paused");
  expect(refreshed).toContain("live task");
  const after = await contextPack(fixture.project, { mode: "resume", name }, deps);
  expect(after).not.toContain("Next chunk:");
  expect(after).toContain("Stop execution: spec is paused");
});

test("the PR decision and sitter see the same standing mode after a board override and clear", async () => {
  fixture.write("CLAUDE.md", "---\nship: auto\n---\n# Checkout\n");
  const settings = "---\ndocs: main\nboard:\n  record: on\n";
  fixture.write("../_playbook/settings.md", settings + "---\n");
  const record = fakeRecord();
  const deps = contextDeps({ seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const check = async (expected: string) => {
    for (const mode of ["status", "babysit"] as const) {
      const pack = await contextPack(fixture.project, { mode, name, ...(mode === "babysit" && { hint: "A" }) }, deps);
      expect(pack.split("\n").filter(line => line.startsWith("Standing ship mode:"))).toEqual(["Standing ship mode: " + expected]);
    }
  };
  const spec = specDoc({ layout: FIELDS_LAYOUT });
  seedRecord(record, {
    [specDocPath(name)]: specDoc(),
    [phaseDocPath(name, "1")]: phaseDoc({ pr: "A", tasks: [task({ done: true })] }),
  });
  await check("auto (spec)");
  seedRecord(record, { [specDocPath(name)]: { ...spec, ship: "hold-for-review" } });
  await check("hold-for-review (spec)");
  seedRecord(record, { [specDocPath(name)]: spec });
  await check("unset");
  fixture.write("../_playbook/settings.md", settings + "pr:\n  ship: hold-for-review\n---\n");
  await check("hold-for-review (settings)");
});

test("a missing frozen board cannot grant a sitter stale file auto", async () => {
  fixture.write("progress.md", "> On the board since yesterday.\n" + first);
  fixture.write("CLAUDE.md", "---\nship: auto\n---\n");
  const result = await contextPack(fixture.project, { mode: "babysit", name, hint: "A" }, contextDeps());
  expect(result).toMatch(/^Stop: .*board snapshot unavailable/);
});

const sentOn = (phase: string): Assignment => ({ spec: name, phase, cwd: fixture.project, person: "anton", ofSpecCrew: false, hasClaimed: false, ended: () => false });

test("one worker result survives a middle cut and refreshes changed sources without changing the plan", async () => {
  const worker = sentOn("2");
  fixture.write("../_playbook/settings.md", "---\ngates:\n  bootstrap: session-start\n---\n");
  fixture.write("../_playbook/gates.md", "## session-start\n- [ ] Verify local setup before claiming\n");
  fixture.write("technical.md", "## Collector\nOriginal rules\n## Hosting\nUnrelated rules");
  fixture.write("design.md", "");
  const long = "x".repeat(8100) + "MIDDLE" + "y".repeat(8100);
  fixture.write("in-flight/phase-2.md", long);
  fixture.write("in-flight/phase-1.md", "Review the billing exception if scope expands");
  const read = () => load("2", contextDeps({ worker }));
  const path = (output: string) => /^Saved result: (.+)$/m.exec(output)![1]!;
  const first = await read();
  try {
    expect(first).toContain("Verify local setup before claiming");
    expect(first).toContain("Use normal placement and join");
    expect(first).toContain("Missing — design.md");
    expect(first).toContain("## Collector");
    expect(first).not.toContain("Unrelated rules");
    expect(first).not.toContain("billing exception");
    const shortened = first.replace(long, "…");
    expect(shortened).toContain("<spec-pack");
    expect(shortened).toContain("</spec-pack>");
    fixture.write("in-flight/phase-2.md", "new answer");
    fixture.write("design.md", "# Agreed");
    fixture.write("technical.md", "## Collector\nReplaced rules\n## Hosting\nUnrelated rules");
    const next = await read();
    try {
      expect(next).toContain("new answer");
      expect(next).not.toMatch(/Missing — design.md|MIDDLE/);
      expect(next.match(/technical.md sha256:\w+/)?.[0]).not.toBe(first.match(/technical.md sha256:\w+/)?.[0]);
      const saved = readFileSync(path(shortened), "utf8");
      expect(saved).toContain(long);
      expect(saved).toContain("billing exception");
      expect(statSync(path(shortened)).mode & 0o077).toBe(0);
    } finally { unlinkSync(path(next)); }
  } finally { unlinkSync(path(first)); }
});

test("a new worker hears about edits left in its folder, and may work on a done phase only as its brief says", async () => {
  const worker = sentOn("1");
  fixture.write("progress.md", first.replace("[ ]", "[x]") + second);
  fixture.write("phases/phase-1.md", "---\nneeds: []\n---\n- [x] neighbor task\n");
  const status = (result: object) => stubRunner([[["git", "--no-optional-locks", "status"], result]]);
  const read = async (runner: ReturnType<typeof stubRunner>) => {
    const pack = await load("1", contextDeps({ worker, runner }));
    unlinkSync(/^Saved result: (.+)$/m.exec(pack)![1]!);
    return pack;
  };
  const pack = await read(status({ stdout: " M src/a.ts\0" }));
  expect(pack).toContain("Unsaved edits from an earlier worker: 1 file (src/a.ts)");
  expect(pack).toContain("All tasks of phase 1 are done. Do only what your brief asks for");
  expect(pack).not.toContain("Stop execution");
  expect(await read(status({ code: 128, stderr: "fatal: index" }))).toMatch(/^Stop: .*fatal: index/m);
});
