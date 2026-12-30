import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { renderBrief } from "../crew/brief";
import { workerStart } from "../crew/start-request";
import type { Assignment } from "../crew/assignment";
import { contextPack } from "../commands/context";
import { runCodexCommand } from "../codex";
import { crewDepsOn } from "./crew-fake-deps";
import { parseContextRequest } from "../context/request";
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

const withOrigin = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "/origin" }]]);

const BABYSIT = join(import.meta.dir, "../../babysit.md");
const opening = "Verify the target and authority in Stage B.";
function enter(request: string, deps = contextDeps()) {
  const host = crewDepsOn(deps.runner, { env: { CODEX_THREAD_ID: "test" } });
  return runCodexCommand(["spec", request], fixture.project, host, async ([, ...args], project, _, options) =>
    contextPack(project, parseContextRequest(args), { ...deps, onWorkflow: options?.onWorkflow }));
}

test("the entry distinguishes an actual stop from one quoted in the selected phase", async () => {
  fixture.write("phases/phase-2.md", "---\nneeds: [1]\n---\n- [ ] chosen task\n");
  const waiting = await enter("execute checkout 2");
  expect(waiting).toContain("Stop execution: Phase 2 is waiting");
  expect(waiting).not.toContain(opening);
  fixture.write("CLAUDE.md", "A user saw Stop execution: Phase 2 is waiting");
  const ready = await enter("execute checkout 1");
  expect(ready).toContain("Stop execution: Phase 2 is waiting");
  expect(ready.split(opening)).toHaveLength(2);
  expect(ready).toEndWith("</spec-pack>");
  expect(ready.indexOf(opening)).toBeLessThan(ready.indexOf("<spec-pack"));
});

test("only a ready sitter gets the opening and keeps its hold", async () => {
  fixture.write("phases/phase-1.md", "---\npr: A\n---\n- [ ] first\n");
  const guide = "Verify the assigned PR group";
  for (const hint of ["Z", "A"]) {
    const stopped = await enter("babysit checkout " + hint);
    expect(stopped).toContain(hint === "Z" ? "No PR group Z" : "Open phases in group A");
    expect(stopped).not.toContain(guide);
  }
  fixture.write("progress.md", first.replace("[ ]", "[x]") + second);
  fixture.write("phases/phase-1.md", "---\npr: A\n---\n- [x] first\n");
  const held = await enter("babysit checkout A hold");
  expect(held).toContain(guide);
  expect(held.split(readFileSync(BABYSIT, "utf8").trim())).toHaveLength(2);
  expect(held).toContain('codex.ts spec "<your request, word for word>" [<revision>] -- X`');
  // A crew's sitter types the request of its first message.
  const { prompt } = workerStart({ runtime: "codex", cwd: fixture.project, title: "", revision: "r", request: { subCommand: "babysit", spec: name, target: "A", hold: true },
    brief: { file: "", text: renderBrief({ overseer: "o1", spec: name, target: { group: "A" }, tree: fixture.project, notes: [], instructions: [] }) } });
  expect(await enter(/^Request: (.+)$/m.exec(prompt)![1]!)).toBe(held);
  expect(held).toContain("Mode: hold-for-review");
});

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
  const pack = await enter("execute checkout 2");
  expect(pack).not.toContain(opening);
  expect(pack).toContain(`Stop execution: spec is ${status}`);
  expect(pack).toContain("chosen task");
});

test("a status-only record edit overrides the active guide even at the same plan version", async () => {
  fixture.write("../_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  const record = fakeRecord();
  const deps = contextDeps({ runner: withOrigin, seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const spec = specDoc({ layout: FIELDS_LAYOUT, phases: ["2"], status: "active" });
  seedRecord(record, {
    [specDocPath(name)]: spec,
    [phaseDocPath(name, "2")]: phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "live task" })] }),
  });
  const before = await enter("resume checkout", deps);
  expect(before).toContain("Show Stage A");
  expect(before).toContain("Next chunk: Phase 2");
  expect(before).toContain("live task");
  seedRecord(record, { [specDocPath(name)]: { ...spec, status: "paused" } });
  const refreshed = await enter("execute checkout 2", deps);
  expect(refreshed).not.toContain(opening);
  expect(refreshed).toContain("Board: live · plan v1");
  expect(refreshed).toContain("status: active");
  expect(refreshed).toContain("Stop execution: spec is paused");
  expect(refreshed).toContain("live task");
  const after = await enter("resume checkout", deps);
  expect(after).not.toContain("Show Stage A");
  expect(after).not.toContain("Next chunk:");
  expect(after).toContain("Stop execution: spec is paused");
});

test("the PR decision and sitter see the same standing mode after a board override and clear", async () => {
  fixture.write("CLAUDE.md", "---\nship: auto\n---\n# Checkout\n");
  const settings = "---\ndocs: main\nboard:\n  record: on\n";
  fixture.write("../_playbook/settings.md", settings + "---\n");
  const record = fakeRecord();
  const deps = contextDeps({ runner: withOrigin, seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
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

const sentOn = (phase: string): Assignment => ({ spec: name, phase, cwd: fixture.project, person: "anton", ofSpecCrew: false, hasClaimed: false, sentFor: {}, answerTo: () => undefined, ended: () => false });

test("worker setup failures keep the retained stop or the original missing ledger refusal", async () => {
  const runner = stubRunner([[["git", "--no-optional-locks", "status"], { stdout: "" }]]);
  const read = () => enter("execute checkout 2", contextDeps({ worker: sentOn("2"), runner }));
  fixture.write("../_playbook/settings.md", "---\ngates:\n  bootstrap: setup\n---\n");
  const stopped = await read();
  const path = /^Saved result: (.+)$/m.exec(stopped)![1]!;
  try {
    expect(stopped).not.toContain(opening);
    expect(readFileSync(path, "utf8")).toContain("Stop before claim: missing startup gate setup");
  } finally { unlinkSync(path); }
  unlinkSync(fixture.spec() + "/ledger/INDEX.md");
  expect(await read()).toBe("Stop: missing ledger/INDEX.md. Check the spec layout before proceeding.");
});

test("one worker result survives a middle cut and refreshes changed sources without changing the plan", async () => {
  const worker = sentOn("2");
  fixture.write("../_playbook/settings.md", "---\ngates:\n  bootstrap: session-start\n---\n");
  fixture.write("../_playbook/gates.md", "## session-start\n- [ ] Verify local setup before claiming\n");
  fixture.write("technical.md", "## Collector\nOriginal rules\n## Hosting\nUnrelated rules");
  fixture.write("design.md", "");
  const long = "x".repeat(8100) + "MIDDLE" + "y".repeat(8100);
  fixture.write("in-flight/phase-2.md", long);
  fixture.write("in-flight/phase-1.md", "Review the billing exception if scope expands");
  const runner = stubRunner([[["git", "--no-optional-locks", "status"], { stdout: "" }]]);
  const read = () => enter("execute checkout 2", contextDeps({ worker, runner }));
  const path = (output: string) => /^Saved result: (.+)$/m.exec(output)![1]!;
  const first = await read();
  try {
    expect(first).toContain("Verify local setup before claiming");
    expect(first).toContain("Use normal placement and join");
    expect(first).toContain("Missing — design.md");
    expect(first).not.toContain(opening);
    expect(first).toContain("## Collector");
    expect(first).not.toContain("Unrelated rules");
    expect(first).not.toContain("billing exception");
    const shortened = first.replace(long, "…");
    expect(shortened).toContain("<spec-pack");
    expect(shortened).toContain("</spec-pack>");
    fixture.write("in-flight/phase-2.md", "new answer · Stop: the assigned owner changed.");
    fixture.write("design.md", "# Agreed");
    fixture.write("technical.md", "## Collector\nReplaced rules\n## Hosting\nUnrelated rules");
    const next = await read();
    try {
      expect(next).toContain("new answer");
      expect(next.split(opening)).toHaveLength(2);
      const bytes = Number(/Assignment: (\d+) bytes/.exec(next)?.[1]);
      expect(readFileSync(path(next)).subarray(0, bytes).toString()).toBe(next.slice(next.indexOf("<spec-pack")));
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
    const pack = await enter("execute checkout 1", contextDeps({ worker, runner }));
    expect(pack).not.toContain(opening);
    unlinkSync(/^Saved result: (.+)$/m.exec(pack)![1]!);
    return pack;
  };
  const pack = await read(status({ stdout: " M src/a.ts\0" }));
  expect(pack).toContain("Unsaved edits from an earlier worker: 1 file (src/a.ts)");
  expect(pack).toContain("All tasks of phase 1 are done. Do only what your brief asks for");
  expect(pack).not.toContain("Stop execution");
  expect(await read(status({ code: 128, stderr: "fatal: index" }))).toMatch(/^Stop: .*fatal: index/m);
});
