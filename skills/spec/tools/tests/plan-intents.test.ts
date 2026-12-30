import { describe, expect, test } from "bun:test";
import { PLAN_INTENTS, planIntentPlanner, type PlanCommand } from "../plan/plan-intents";
import { viewOf } from "./fake-record";

const SAMPLES: Record<PlanCommand, object> = {
  addWork: { spec: "s", title: "T", edges: { work: "setup", needs: ["1"], why: { "1": "host" } }, tasks: ["x"] },
  add: { spec: "s", title: "T", edges: { needs: ["1"], pr: "B", code: false }, tasks: ["x"] },
  addPlaced: { spec: "s", title: "T", edges: {}, tasks: ["x"], at: { id: "8", file: "phases/phase-8-t.md" } },
  splitPlaced: { spec: "s", id: "3", titles: ["Rest"], items: [["3.1"]], at: [{ id: "3a", file: "phases/phase-3a-rest.md" }] },
  splitWork: { spec: "s", id: "3", titles: ["Rest"], items: [["3.1", "3.2"]] },
  moveWork: { spec: "s", tasks: ["3.1"], to: "4", from: "3" },
  split: { spec: "s", id: "3", titles: ["Rest"], items: [[1, 2]] },
  move: { spec: "s", tasks: ["3.1"], to: "4", from: "3" },
  task: { spec: "s", phase: "3", action: "edit", task: "3.1", text: "x" },
  taskCovered: { spec: "s", phase: "3", action: "drop", task: "3.1", requested: { D1: "Compare both" } },
  setWork: { spec: "s", phase: "1", fields: { work: "design", why: { "2": "sample" } } },
  set: { spec: "s", phase: "3", fields: { needs: [], needsDeployed: ["1"], sameFilesAs: [], pr: null, gate: "design", title: "T", outcome: "" } },
  "confirm-release": { spec: "s", phase: "1", day: "2026-11-12", coverage: "v1" },
  deployed: { spec: "s", phase: "1", day: "2026-11-12" },
  park: { spec: "s", phase: "1", question: "Q?", recommend: "no", at: "T1" },
  unpark: { spec: "s", phase: "1", answer: "A", at: "T2" },
  ask: { spec: "s", phase: "1", question: "Q?", recommend: "no", at: "T1", by: "session-1" },
  answer: { spec: "s", id: "q3", text: "A", by: "Anton", at: "T2", ifVersion: "abc" },
  note: { spec: "s", phase: "1", note: "# In-flight\n\nPick up here.\n", at: "T3", by: "session-1" },
  pushed: { spec: "s", cutFrom: "c0", from: "a", to: "b", by: { lane: "A", phase: "1" } },
};

describe("plan intents", () => {
  test("each command's queued args read back as they were written", () => {
    for (const [command, args] of Object.entries(SAMPLES) as [PlanCommand, object][]) {
      expect(PLAN_INTENTS[command].read(JSON.parse(JSON.stringify(args)))).toEqual(args as never);
    }
  });

  test("a malformed change has no plan, never a guess", () => {
    expect(PLAN_INTENTS.set.read({ spec: "s", phase: "3", fields: { gate: "legal" } })).toBeUndefined();
    expect(PLAN_INTENTS.split.read({ spec: "s", id: "3", titles: ["x"], items: [[0]] })).toBeUndefined();
    expect(planIntentPlanner("add")("nonsense")).toBeUndefined();
  });

  test("a readable intent for a spec not on the board refuses", () => {
    expect(planIntentPlanner("move")(SAMPLES.move)?.(viewOf({}))).toEqual({ refused: "s is not on the board" });
  });
});
