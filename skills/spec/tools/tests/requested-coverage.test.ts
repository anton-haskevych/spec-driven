import { afterEach, beforeEach, expect, test } from "bun:test";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { corrections } from "../plan/displaced-changes";
import { mergeRequests, readRequested } from "../plan/requested";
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
  // Whoever read it can answer that the task stays.
  changes.markShown(kept.ok ? kept.value.map(({ id }) => id) : [], SESSION);
  await phase("task", "alpha", "1", "--edit", "1.1", "Compare the readers on cold starts [D1]");
  expect(changes.displaced()).toEqual({ ok: true, value: [] });
});

test("a new task settles no other new task that found no place", () => {
  const { changes } = offlinePlan(tree, BOTH), adds = (text: string) => ({ spec: "alpha", phase: "1", action: "add", texts: [text] });
  const kept = { id: 7, marker: null, command: "task", args: JSON.stringify(adds("Mine")), author: "{}", madeAt: 0, reason: "no plan", shownTo: [SESSION] };
  const after = (text: string) => corrections({ ...changes, displaced: () => ({ ok: true, value: [kept] }) }, "task", adds(text), SESSION);
  expect([after("Something else"), after("Mine")]).toEqual([[], [7]]);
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

test("an old checkout can't drop what main asks for since, and says where it comes from", async () => {
  const { runner, phase } = offlinePlan(tree, BOTH), run = runner.run, main = "b".repeat(40);
  const guide = "# Alpha\n## Requested deliverables\n- [D1] Compare both readers.\n";
  const answers: Record<string, string> = { "git rev-parse --verify --quiet refs/remotes/origin/main^{commit}": main, "git merge-base HEAD origin": "c".repeat(40), [`git show ${main}:./CLAUDE.md`]: guide, [`git show ${"c".repeat(40)}:./CLAUDE.md`]: "# Alpha\n" };
  runner.run = (argv, options) => {
    const answer = answers[argv.join(" ").replace(`merge-base HEAD ${main}`, "merge-base HEAD origin")];
    return answer === undefined ? run(argv, options) : { code: 0, stdout: answer, stderr: "" };
  };
  await phase("task", "alpha", "1", "--drop", "1.1");
  expect(await phase("task", "alpha", "1", "--drop", "1.2")).toContain("[D1] Compare both readers.");
});

test("a declaration counts until a side that can be read whole takes it out", () => {
  const D1 = "- [D1] One", D2 = "- [D2] Two", read = (...lines: string[]) => readRequested(["## Requested deliverables", ...lines].join("\n"));
  const ids = (parted: string[], here: string[], there: string[]) => Object.keys(mergeRequests(read(...parted).requests, [read(...here), read(...there)])).sort();
  expect(ids([], [], [D1]), "main is newer").toEqual(["D1"]);
  expect(ids([D1], [D1, D2], [D1]), "added here").toEqual(["D1", "D2"]);
  expect(ids([D1], [], [D1]), "dropped here").toEqual([]);
  expect(ids([D1], [D1], []), "dropped on main").toEqual([]);
  expect(ids([D1], ["- [D1]One"], [D1]), "mistyped here").toEqual(["D1"]);
});

test("only a list entry of its section asks for something", () => {
  expect(readRequested("- [D9] Before\n## Requested deliverables\n\n[D3] was answered.\n```\n- [D4] Example\n```\n- [D1] First: with a colon\n  - a detail\n- [D1] Again\n1. [D2] Counted\n## Files\n- [D5] After\n"))
    .toEqual({ requests: { D1: "First: with a colon" }, problems: [expect.stringContaining("[D1] stands there twice"), expect.stringContaining("1. [D2] Counted")] });
});
