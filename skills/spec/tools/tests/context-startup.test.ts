import { afterEach, beforeEach, expect, test } from "bun:test";
import { contextPack } from "../commands/context";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { FIELDS_LAYOUT } from "../record/layout";
import { contextDeps, createContextFixture } from "./context-fixture";
import { fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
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

const resume = { kind: "local-pilot", spec: name, mode: "resume", phase: "2" } as const;
const confirmed = () => contextDeps({ workflow: { ...resume, confirmed: true } });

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
  const orientation = await contextPack(fixture.project, { mode: "resume", name, hint: "2" }, contextDeps({ workflow: resume }));
  expect(orientation).toContain("Next chunk: Phase 2");
  expect(orientation).not.toContain("gotcha-a.md");
  fixture.write("phases/phase-2.md", "---\nneeds: [1]\n---\n- [ ] chosen task\n");
  for (const deps of [contextDeps(), confirmed()]) {
    const pack = await load("2", deps);
    expect(pack).toContain("Stop execution: Phase 2 is waiting");
    expect(pack).toContain("needs 1");
    expect(pack).toContain("chosen task");
    expect(pack).not.toContain("neighbor task");
  }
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
  const orientation = await contextPack(fixture.project, { mode: "resume", name }, contextDeps({ workflow: resume }));
  expect(orientation).toContain(`Stop execution: spec is ${status}`);
  expect(orientation).toContain("Requested phase: Phase 2");
  expect(orientation).not.toContain("Next chunk:");
  const pack = await load("2", confirmed());
  expect(pack).toContain(`Stop execution: spec is ${status}`);
  expect(pack).toContain("chosen task");
});

test("a status-only record edit overrides the active guide even at the same plan version", async () => {
  fixture.write("../_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  const record = fakeRecord();
  const deps = contextDeps({ seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record) }) } });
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
  const local = await load("2", { ...deps, workflow: { ...resume, confirmed: true } });
  expect(local).toContain("Stop execution: spec is paused");
  expect(local).toContain("Joined plan is read-only");
  expect(local).toContain("live task");
  const after = await contextPack(fixture.project, { mode: "resume", name }, deps);
  expect(after).not.toContain("Next chunk:");
  expect(after).toContain("Stop execution: spec is paused");
});
