import { describe, expect, test } from "bun:test";
import type { SpecState } from "../core/spec-state";
import { planJoin } from "../plan/join";
import { joinedSpecState } from "../plan/state-source";
import { readySet } from "../ready/ready-set";
import { copyOf, specFiles, SPEC, type PhaseSpec } from "./join-fixtures";

function readyIds(state: SpecState): { ready: string[]; waiting: string[] } {
  const set = readySet(state, new Map());
  return { ready: set.ready.map((phase) => phase.id), waiting: set.waiting.map(({ phase }) => phase.id) };
}

function sameReadySet(phases: readonly PhaseSpec[]): void {
  const base = copyOf("main", "a".repeat(40), specFiles(phases));
  const plan = planJoin({ spec: SPEC, base, trees: [], onBase: () => true, joinedAt: "2026-11-11T21:00:00-08:00" });
  if ("refused" in plan) throw new Error(plan.refused);
  expect(readyIds(joinedSpecState(base.state.spec, () => undefined, plan))).toEqual(readyIds(base.state));
}

describe("join writes the edges the ready set computes today", () => {
  test("a completed middle phase cannot release work behind an open first phase", () => {
    sameReadySet([{ id: "1", tasks: ["a"] }, { id: "2", done: true, tasks: [["b", true]] }, { id: "3", tasks: ["c"] }]);
  });

  test("a linear spec: each phase needs the one before it", () => {
    const phases: PhaseSpec[] = [
      { id: "1", done: true, tasks: [["a", true]] },
      { id: "2", tasks: [["b", true], "c"] },
      { id: "3", tasks: ["d"] },
      { id: "4", tasks: ["e"] },
    ];
    sameReadySet(phases);
    const base = copyOf("main", "a".repeat(40), specFiles(phases));
    const plan = planJoin({ spec: SPEC, base, trees: [], onBase: () => true, joinedAt: "2026-11-11T21:00:00-08:00" });
    expect("refused" in plan ? [] : plan.phases.map((phase) => phase.needs)).toEqual([[], ["1"], ["2"], ["3"]]);
  });

  test("a partly-edged spec: an undeclared phase needs every earlier one", () => {
    const phases: PhaseSpec[] = [
      { id: "1", done: true, edges: "needs: []", tasks: [["a", true]] },
      { id: "2", edges: "needs: [1]\nsame-files-as: [3]", tasks: ["b"] },
      { id: "3", edges: "needs: [1]", tasks: [["c", true], "d"] },
      { id: "4", tasks: ["e"] },
      { id: "5", edges: "needs: []\npr: B", tasks: ["f"] },
      { id: "6", edges: "needs-deployed: [1]", tasks: ["g"] },
    ];
    sameReadySet(phases);
    const base = copyOf("main", "a".repeat(40), specFiles(phases));
    const plan = planJoin({ spec: SPEC, base, trees: [], onBase: () => true, joinedAt: "2026-11-11T21:00:00-08:00" });
    expect("refused" in plan ? [] : plan.phases.map((phase) => phase.needs)).toEqual([[], ["1"], ["1"], ["1", "2", "3"], [], []]);
  });
});

test("linear migration skips open setup but still sees open code before a completed build", () => {
  const tail: PhaseSpec[] = [
    { id: "2", edges: "work: setup", tasks: ["Configure"] },
    { id: "3", edges: "work: code", done: true, tasks: [["Done", true]] },
    { id: "4", edges: "work: code", tasks: ["Build"] },
  ];
  sameReadySet(tail);
  sameReadySet([{ id: "1", edges: "work: code", tasks: ["Earlier build"] }, ...tail]);
});

test("a linear follow-up still waits for setup after the independent code lands first", () => {
  const base = copyOf("main", "base", specFiles([
    { id: "1", edges: "work: setup", tasks: ["Configure"] },
    { id: "2", edges: "work: code", tasks: ["Build"] },
    { id: "3", edges: "work: ask", tasks: ["Tell owner"] },
  ]));
  const plan = planJoin({ spec: SPEC, base, trees: [], onBase: () => true, joinedAt: "2026-12-26T15:20:00Z" });
  if ("refused" in plan) throw Error(plan.refused);
  const joined = joinedSpecState(base.state.spec, () => undefined, plan);
  for (const state of [base.state, joined]) {
    state.phases[1]!.done = true;
    expect(readyIds(state)).toEqual({ ready: ["1"], waiting: ["3"] });
    state.phases[0]!.done = true;
    expect(readyIds(state).ready).toEqual(["3"]);
  }
});
