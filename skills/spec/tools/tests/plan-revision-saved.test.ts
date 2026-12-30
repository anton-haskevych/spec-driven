import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { planCommand } from "../commands/plan";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { joinDeps, phaseDeps } from "./command-deps";
import type { ChangesHere } from "../record/changes-here";
import { commitLog, docOf, recordPhaseOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, releaseRequest, specDoc, task } from "./record-factories";
import { revisionFixture } from "./revision-fixture";
import { createTree, joinedFiles, type Tree } from "./tree";

// A revision of plans on the board is saved here and leaves later. What happens on the board in between is the point.

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const PHASES = [phaseDoc({ tasks: ["1.1", "1.2", "1.3"].map(id => task({ id, text: "Work " + id })) }), phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Other work" })] })];
const SAVED = /^plan: saved\. The board has it here, GitHub gets it in the background\./;

// Nothing leaves before `sends`.
function offline(phases = PHASES) {
  const fixture = revisionFixture(tree, phases), { record } = fixture;
  const seams = { ...fixture.seams, recordPorts: (...git: Parameters<NonNullable<typeof fixture.seams.recordPorts>>) => {
    const ports = fixture.seams.recordPorts!(...git)!;
    return { ...ports, changes: ports.changes && { ...ports.changes,
      save: (...asked: Parameters<ChangesHere["save"]>) => quiet(ports.changes!.save(...asked)), saveOnce: (...asked: Parameters<ChangesHere["saveOnce"]>) => quiet(ports.changes!.saveOnce(...asked)) } };
  } };
  const plan = (args: string[]) => planCommand(tree.root, args, joinDeps({ ...fixture, seams }));
  const preview = async (changes: object[], more: { also?: string[]; preferredOrder?: object[] } = {}) => {
    const also = (more.also ?? []).flatMap(name => ["--also", name]), version = (docOf(record, "specs/alpha/spec.json") as { planVersion: number }).planVersion;
    const shown = await plan(["revise", "alpha", "--file", tree.write("draft.json", JSON.stringify({ planVersion: version, changes, preferredOrder: more.preferredOrder })), ...also]);
    expect(shown).toStartWith("{");
    return { shown: JSON.parse(shown), apply: () => plan(["revise", "alpha", "--file", tree.write("preview.json", shown), ...also, "--apply"]) };
  };
  const phase = (...args: string[]) => phaseCommand(tree.root, args, phaseDeps({ ...fixture, seams }));
  const changes = fixture.seams.recordPorts!(undefined as never)!.changes!;
  const lands = (id: string, doc: object, spec = "alpha") => record.landFromAnotherMachine([{ path: `specs/${spec}/phases/${id}.json`, text: serializeDoc(doc) }]);
  return { ...fixture, show: () => plan(["show", "alpha"]), preview, phase, lands, sends: () => changes.letLeave(() => true), changes, version: (spec = "alpha") => (docOf(record, `specs/${spec}/spec.json`) as { planVersion: number }).planVersion };
}
const quiet = <T extends object>(saved: T) => ({ ...saved, send: undefined });

const tasksOf = (record: Parameters<typeof recordPhaseOf>[0], spec: string, id: string) => (recordPhaseOf(record, spec, id) as { tasks: { id: string }[] }).tasks.map(each => each.id);

test("a split keeps its number, its file and the tasks it was agreed for, whatever lands before it, and happens once", async () => {
  const { record, preview, lands, sends, version } = offline();
  const { apply } = await preview([{ splitPhase: { id: "1", titles: ["Later"], items: [[2]] } }]);
  expect(await apply()).toMatch(SAVED);
  expect(existsSync(join(tree.root, "docs/specs/alpha/phases/phase-1a-later.md"))).toBeTrue();
  // The first task is finished, so "#2" is another one now. And there is a new one.
  lands("1", { ...PHASES[0]!, tasks: [{ ...PHASES[0]!.tasks[0]!, done: true, evidence: "seen" }, ...PHASES[0]!.tasks.slice(1), task({ id: "1.4", text: "New" })] });
  expect(await apply()).toMatch(/^plan: already saved here/);
  await sends();
  expect([tasksOf(record, "alpha", "1"), tasksOf(record, "alpha", "1a"), version()]).toEqual([["1.1", "1.3", "1.4"], ["1.2"], 2]);
  expect(recordPhaseOf(record, "alpha", "1a")).toMatchObject({ file: "phases/phase-1a-later.md" });
  const tip = record.tip;
  expect(await apply()).toBe(`plan: already on the board at ${tip}`);
  expect(record.tip).toBe(tip);
});

test("what was finished meanwhile stays where it is, and its author hears it", async () => {
  const { record, preview, lands, sends, changes } = offline();
  const { apply } = await preview([{ moveRemainingTasks: { fromPhase: "1", toPhase: "2" } }, { changeTask: { phase: "2", action: "edit", task: "2.1", text: "Better words" } }, { retirePhase: { phase: "1", replacedBy: "2", reason: "One phase" } }]);
  await apply();
  lands("1", { ...PHASES[0]!, tasks: PHASES[0]!.tasks.map(each => each.id === "1.2" ? { ...each, done: true, evidence: "seen" } : each) });
  lands("2", { ...PHASES[1]!, tasks: PHASES[1]!.tasks.map(each => ({ ...each, done: true, evidence: "seen" })) });
  await sends();
  expect([tasksOf(record, "alpha", "1"), tasksOf(record, "alpha", "2")]).toEqual([["1.2"], ["2.1", "1.1", "1.3"]]);
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ retired: { reason: "One phase" } });
  expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ tasks: [{ text: "Other work" }, {}, {}] });
  expect([changes.waiting(), changes.displaced()]).toEqual([{ ok: true, value: [] }, { ok: true, value: [] }]);
});

test("a revision without a place is kept whole and says which step it was, and the same command doesn't save it again", async () => {
  const { record, preview, lands, sends, changes } = offline();
  const { apply } = await preview([{ setPhase: { phase: "2", fields: { title: "Fine" } } }, { moveRemainingTasks: { fromPhase: "1", toPhase: "2" } }, { retirePhase: { phase: "1", replacedBy: "2", reason: "One phase" } }]);
  await apply();
  lands("1", { ...PHASES[0]!, tasks: [...PHASES[0]!.tasks, task({ id: "1.4", text: "New" })] });
  await sends();
  expect(recordPhaseOf(record, "alpha", "2")).toEqual(PHASES[1]!);
  expect(changes.displaced()).toMatchObject({ ok: true, value: [{ command: "revise", reason: expect.stringContaining("step 3 (retirePhase)") }] });
  expect(await apply()).toMatch(/^plan: not saved\. The board had no place/);
  expect(await (await preview([{ setPhase: { phase: "2", fields: { title: "Fine" } } }])).apply()).toMatch(SAVED);
});

test("a number that somebody else took first is not given again, and what was meant for that phase never reaches theirs", async () => {
  const { record, phase, lands, sends, changes } = offline();
  expect(await phase("add", "alpha", "Mine", "--work", "setup", "--task", "My task")).toContain("phase 3");
  expect(await phase("set", "alpha", "3", "--title", "Mine too")).toContain("phase 3");
  seedRecord(record, { "specs/alpha/spec.json": specDoc({ name: "alpha", phases: ["1", "2", "3"], layout: RECORD_LAYOUT }) });
  lands("3", phaseDoc({ id: "3", title: "Theirs", file: "phases/phase-3-theirs.md" }));
  await sends();
  expect(recordPhaseOf(record, "alpha", "3")).toMatchObject({ title: "Theirs" });
  expect(changes.displaced()).toMatchObject({ ok: true, value: [{ command: "addPlaced", reason: expect.stringContaining('"Theirs"') }, { command: "setWork" }] });
});

test("a new phase and a new task keep what later steps say about them", async () => {
  const { record, preview, lands, sends } = offline();
  const { shown, apply } = await preview([{ changeTask: { phase: "2", action: "add", texts: ["Mine"] } }, { addPhase: { title: "Check", tasks: [], edges: { work: "setup" } } }, { moveTasks: { fromPhase: "2", toPhase: "3", tasks: ["2.2"] } }]);
  expect(shown.steps[1].phases).toEqual([{ id: "3", file: "phases/phase-3-check.md" }]);
  await apply();
  lands("2", { ...PHASES[1]!, tasks: [...PHASES[1]!.tasks, task({ id: "2.2", text: "Theirs" })] });
  await sends();
  expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ tasks: [{ text: "Other work" }, { text: "Theirs" }] });
  expect(recordPhaseOf(record, "alpha", "3")).toMatchObject({ tasks: [{ id: "2.3", text: "Mine" }] });
});

test("over two specs it is one change, also when one of them has nothing left to change", async () => {
  const beta = [phaseDoc({ tasks: [task({ text: "Beta work" })] })];
  joinedFiles(tree, beta, "beta");
  const { record, preview, lands, sends, version } = offline();
  seedRecord(record, joinedDocs("beta", beta, { layout: RECORD_LAYOUT }));
  const { apply } = await preview([{ setPhase: { phase: "2", fields: { title: "Renamed" } } }, { changeTask: { fromSpec: "beta", phase: "1", action: "edit", task: "1.1", text: "New words" } }], { also: ["beta"] });
  expect(await apply()).toMatch(SAVED);
  lands("1", { ...beta[0]!, tasks: [{ ...beta[0]!.tasks[0]!, done: true, evidence: "seen" }] }, "beta");
  const before = commitLog(record).length;
  await sends();
  expect([recordPhaseOf(record, "alpha", "2"), version(), version("beta"), commitLog(record).length - before]).toEqual([expect.objectContaining({ title: "Renamed" }), 2, 1, 1]);
  expect(await apply()).toMatch(/^plan: already on the board/);
});

test("more than fifty steps go as one, are shown, hold what comes later and arrive", async () => {
  const many = Array.from({ length: 60 }, (_, n) => phaseDoc({ id: String(n + 1), file: `phases/phase-${n + 1}.md`, tasks: [task({ id: `${n + 1}.1` })] }));
  const { record, preview, phase, sends, version } = offline(many);
  const { apply } = await preview(many.map(({ id }) => ({ setPhase: { phase: id, fields: { title: "Title " + id } } })));
  expect(await apply()).toMatch(SAVED);
  expect(await phase("set", "alpha", "60", "--title", "Last word")).toContain("v3");
  await sends();
  expect([recordPhaseOf(record, "alpha", "59"), recordPhaseOf(record, "alpha", "60"), version()]).toEqual([expect.objectContaining({ title: "Title 59" }), expect.objectContaining({ title: "Last word" }), 3]);
});

test("a release that starts meanwhile holds it, people here still see it, and it leaves afterwards", async () => {
  const { record, preview, sends, changes, show } = offline();
  const { apply } = await preview([{ setPhase: { phase: "2", fields: { title: "Later" } } }]);
  await apply();
  const spec = docOf(record, "specs/alpha/spec.json") as object;
  seedRecord(record, { "specs/alpha/spec.json": { ...spec, release: releaseRequest() } });
  await sends();
  expect(recordPhaseOf(record, "alpha", "2")).toEqual(PHASES[1]!);
  expect(changes.waiting()).toMatchObject({ ok: true, value: [{ command: "revise", held: true, problem: expect.stringContaining("waits for") }] });
  expect(await show()).toContain("Later");
  seedRecord(record, { "specs/alpha/spec.json": spec });
  await sends();
  expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ title: "Later" });
});
