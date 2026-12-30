import { expect, test } from "bun:test";
import { phaseShapes, planChanges, type PhaseShape } from "../plan/plan-diff";
import { phaseDoc, task } from "./record-factories";

const shape = (phases: Parameters<typeof phaseDoc>[0][]): PhaseShape[] => phaseShapes({ phases: phases.map((each) => phaseDoc(each)) });
const tasks = (...ids: string[]) => ids.map((id) => task({ id, text: `task ${id}` }));
const textOf = (from: PhaseShape[], to: PhaseShape[]) => planChanges(from, to).map(({ text }) => text);

const base = shape([
  { id: "3", pr: "B", tasks: tasks("3.1", "3.2", "3.3", "3.4") },
  { id: "4", pr: "D", needs: ["3"], tasks: tasks("4.1") },
  { id: "5", pr: "D", needs: ["4"], tasks: tasks("5.1") },
]);

test("names phases added, a split, a phase moved to another PR and tasks moved, each with the phases it is about", () => {
  const next = shape([
    { id: "3", pr: "B", tasks: tasks("3.1", "3.2") },
    { id: "3a", pr: "B", needs: ["3"], tasks: tasks("3.3") },
    { id: "4", pr: "E", needs: ["3"], tasks: tasks("4.1") },
    { id: "5", pr: "D", needs: ["4"], tasks: tasks("5.1", "3.4") },
    { id: "6a", pr: "D", needs: ["5"], tasks: tasks("6a.1") },
  ]);
  expect(planChanges(base, next)).toEqual([
    { phases: ["3", "3a"], text: "phase 3 split into 3 and 3a" }, { phases: ["6a"], text: "phase 6a added" },
    { phases: ["4"], text: "phase 4 moved to PR E" }, { phases: ["3", "5"], text: "3.4 moved to phase 5" },
  ]);
});

test("names tasks added, removed or reworded, and edges changed", () => {
  const next = shape([
    { id: "3", pr: "B", tasks: [task({ id: "3.1", text: "other words" }), ...tasks("3.2", "3.3", "3.4", "3.5", "3.6")] },
    { id: "4", pr: "D", needs: ["3"], tasks: [] },
    { id: "5", pr: "D", needs: ["3", "4"], tasks: tasks("5.1") },
  ]);
  expect(textOf(base, next)).toEqual(["3.5, 3.6 added to phase 3", "4.1 removed", "3.1 reworded", "phase 5 now needs 3, 4"]);
  expect(textOf(base, base)).toEqual([]);
});

test("names another gate, kind, title and outcome before the rest, and a task that went to another spec", () => {
  const was = shape([{ id: "3", work: "code", tasks: tasks("3.1", "3.2") }]);
  const is = shape([{ id: "3", work: "check", code: false, gate: "outward", title: "Collect", outcome: "Money arrives.", needs: ["2"], transferred: ["3.2"], tasks: tasks("3.1") }]);
  expect(planChanges(was, is)).toEqual([
    { phases: ["3"], text: 'phase 3 has the gate "outward" now' }, { phases: ["3"], text: "phase 3 is check work now" },
    { phases: ["3"], text: "phase 3 has another outcome", quotes: "outcome" }, { phases: ["3"], text: 'phase 3 is called "Collect" now' },
    { phases: ["3"], text: "3.2 moved to another spec" }, { phases: ["3"], text: "phase 3 now needs 2" },
  ]);
  expect(textOf(is, was)[0]).toBe("phase 3 has no gate any more");
  expect(textOf(shape([{ id: "3" }]), shape([{ id: "3", work: "code" }])), "an old phase that only got its kind written down").toEqual([]);
});

test("switching to merge and editing reasons keeps every remaining wait visible", () => {
  const waits = { id: "4", needsMerged: ["3"], needsDeployed: ["2"], sameFilesAs: ["5"], why: { "3": "use the API" } };
  const next = shape([waits]);
  const report = textOf(shape([{ id: "4", needs: ["3"] }]), next).join(" ");
  for (const word of ["needs-merged 3", "needs-deployed 2", "same-files-as 5", "use the API"]) expect(report).toContain(word);
  expect(report).not.toContain("nothing");
  expect(textOf(next, shape([{ ...waits, why: { "3": "use the schema" } }])).join(" ")).toContain("use the schema");
});
