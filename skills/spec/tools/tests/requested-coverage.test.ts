import { afterEach, beforeEach, expect, test } from "bun:test";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { RECORD_LAYOUT } from "../record/layout";
import { recordPhaseOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { offlinePlan, SESSION } from "./offline-plan";
import { createTree, joinedFiles, type Tree } from "./tree";

// A result that the user asked for keeps a task that delivers it, whoever edits the plan and whenever the edit arrives.

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const requests = (...lines: string[]) => tree.write("docs/specs/alpha/CLAUDE.md", ["# Alpha", "## Requested deliverables", "", ...lines, ""].join("\n"));
const ASKED = "- [D1] Compare both readers and recommend one.";
const BOTH = [phaseDoc({ tasks: [task({ text: "Compare the readers on cold starts [D1]" }), task({ id: "1.2", text: "Compare the readers under load [D1]" })] }), phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Other work" })] })];
const wordsOf = (record: Parameters<typeof recordPhaseOf>[0], id: string) => (recordPhaseOf(record, "alpha", id) as { tasks: { text: string }[] }).tasks.map(({ text }) => text);
const without = (id: string) => ({ ...BOTH[0]!, tasks: BOTH[0]!.tasks.filter((each) => each.id !== id) });

test("two people each drop one of the last two tasks, and the second drop leaves the board alone and is kept whole", async () => {
  const { record, phase, lands, sends, changes } = offlinePlan(tree, BOTH);
  requests(ASKED);
  expect(await phase("task", "alpha", "1", "--drop", "1.1")).toContain("dropped 1.1");
  expect(await phase("task", "alpha", "1", "--drop", "1.2")).toContain("Compare both readers");
  expect(changes.waiting()).toMatchObject({ ok: true, value: [{ args: { task: "1.1" } }] });
  lands("1", without("1.2"));
  await sends();
  expect(wordsOf(record, "1")).toEqual(["Compare the readers on cold starts [D1]"]);
  const kept = changes.displaced();
  expect(kept).toMatchObject({ ok: true, value: [{ args: expect.stringContaining('"task":"1.1"') }] });
  // Whoever read it can answer that the task stays. An added task is no answer.
  changes.markShown(kept.ok ? kept.value.map(({ id }) => id) : [], SESSION);
  await phase("task", "alpha", "2", "--add", "More work");
  await sends();
  expect(changes.displaced()).toMatchObject({ value: [{}] });
  await phase("task", "alpha", "1", "--edit", "1.1", "Compare the readers on cold starts [D1]");
  expect(changes.displaced()).toEqual({ ok: true, value: [] });
});

test("without a declaration a label is only text", async () => {
  const { record, phase, lands, sends } = offlinePlan(tree, BOTH);
  await phase("task", "alpha", "1", "--drop", "1.1");
  lands("1", without("1.2"));
  await sends();
  expect(wordsOf(record, "1")).toEqual([]);
});

test("a wait doesn't land without the result that was agreed with it, and asking again saves nothing twice", async () => {
  const phases = [phaseDoc({ tasks: [task({ text: "Read the logs" })] }), phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Other work" })] })];
  const { record, preview, lands, sends, changes, version } = offlinePlan(tree, phases);
  const { apply } = await preview([{ changeTask: { phase: "1", action: "edit", task: "1.1", text: "Compare the readers in the logs [D2]" } }, { setPhase: { phase: "2", fields: { needs: ["1"] } } }]);
  // Declared after the preview.
  requests("- [D2] Compare both readers.");
  expect(await apply()).toStartWith("plan: saved");
  expect(await apply()).toStartWith("plan: already saved here");
  lands("1", { ...phases[0]!, tasks: [{ ...phases[0]!.tasks[0]!, done: true, evidence: "seen" }] });
  await sends();
  expect([recordPhaseOf(record, "alpha", "2"), version()]).toEqual([phases[1], 1]);
  expect(changes.displaced()).toMatchObject({ ok: true, value: [{ reason: expect.stringContaining("Compare both readers") }] });
  expect(await apply()).toStartWith("plan: not saved");
});

test("a revision keeps the last task too, moves it freely, and a result finished meanwhile counts in a retired phase", async () => {
  const { record, preview, phase, lands, sends, asks } = offlinePlan(tree, BOTH);
  requests(ASKED);
  const drop = (id: string) => ({ changeTask: { phase: "1", action: "drop", task: id } });
  expect(await asks([drop("1.1"), drop("1.2")])).toContain("Compare both readers");
  expect(await phase("task", "alpha", "1", "--edit", "1.1", "Gate: Agree on a reader [D1]")).toContain("reworded");
  await sends();
  const { apply } = await preview([{ moveRemainingTasks: { fromPhase: "1", toPhase: "2" } }, { retirePhase: { phase: "1", replacedBy: "2", reason: "One phase" } }]);
  expect(await apply()).toStartWith("plan: saved");
  const now = recordPhaseOf(record, "alpha", "1") as PhaseDoc;
  lands("1", { ...now, tasks: now.tasks.map((each) => each.id === "1.2" ? { ...each, done: true, evidence: "seen" } : each) });
  await sends();
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ retired: { reason: "One phase" }, tasks: [{ id: "1.2", done: true }] });
});

test("a label that two specs use for different requests doesn't move from one to the other", async () => {
  const { preview, asks, record } = offlinePlan(tree, BOTH);
  const beta = [phaseDoc({ tasks: [task({ text: "Import the dates" })] })];
  joinedFiles(tree, beta, "beta");
  seedRecord(record, joinedDocs("beta", beta, { layout: RECORD_LAYOUT }));
  requests(ASKED);
  tree.write("docs/specs/beta/CLAUDE.md", "# Beta\n## Requested deliverables\n- [D1] Import both date formats.\n");
  const move = { moveTasks: { fromPhase: "1", toSpec: "beta", toPhase: "1", tasks: ["1.1"] } };
  expect(await asks([move], { also: ["beta"] })).toContain("[D1] means one request in alpha and another in beta");
  await preview([{ changeTask: { phase: "1", action: "edit", task: "1.1", text: "Compare cold starts" } }, move], { also: ["beta"] });
});
