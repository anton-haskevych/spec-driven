import { needsOf, readySet } from "../ready/ready-set";
import { joinedSpecState } from "../plan/state-source";
import { describe, expect, test } from "bun:test";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { planJoin, type JoinInput, type JoinPlan } from "../plan/join";
import { copyOf, november11, pointer, specFiles, SPEC } from "./join-fixtures";

const JOINED_AT = "2026-11-11T21:00:00-08:00";

function joined(input: Omit<JoinInput, "spec" | "joinedAt" | "onBase"> & { onBase?: JoinInput["onBase"] }): JoinPlan {
  const plan = planJoin({ spec: SPEC, joinedAt: JOINED_AT, onBase: () => false, ...input });
  if ("refused" in plan) throw new Error(plan.refused);
  return plan;
}

describe("file obligations", () => {
  const attempt = (files: Map<string, string>) => planJoin({ spec: SPEC, base: copyOf("main", "a".repeat(40), files),
    joinedAt: JOINED_AT, trees: [], onBase: () => true });

  test("revision identity, transfers, retired phases and order survive a join", () => {
    const files = specFiles([{ id: "1", tasks: ["Document", "Ship"] }]);
    const history = { version: 4, preferredOrder: [["1"]], phases: [
      { id: "1", file: pointer("1"), title: "P1", needs: [], outcome: "", code: true,
        tasks: [{ id: "2.4", text: "Ship", done: false }], transferred: ["1.2"] },
      { id: "2", file: pointer("2"), title: "P2", needs: [], outcome: "", code: true,
        tasks: [], retired: { reason: "Moved" } },
    ] };
    files.set("revision.json", "{");
    expect(attempt(files)).toMatchObject({ refused: expect.stringContaining("revision.json") });
    files.set("revision.json", JSON.stringify(history));
    expect(attempt(files)).toMatchObject({ spec: { planVersion: 4, preferredOrder: [["1"]] },
      phases: [{ tasks: [{ id: "1.3" }, { id: "2.4" }], transferred: ["1.2"] }, { retired: { reason: "Moved" } }] });
  });

  test("missing phase prose cannot turn into an empty phase", () => {
    const files = specFiles([{ id: "1", tasks: ["Ship"] }]);
    files.delete(pointer("1"));
    expect(attempt(files)).toMatchObject({ refused: expect.stringContaining(pointer("1")) });
  });

  test("examples are harmless, nested progress and attached instructions are obligations", () => {
    const files = specFiles([{ id: "1", tasks: ["Ship"] }]);
    const progress = files.get("progress.md")!;
    files.set("progress.md", progress + "\n~~~md\n- [ ] Example\n~~~\n");
    expect(attempt(files)).toHaveProperty("phases");
    files.set("progress.md", progress + "  - [ ] Wait for approval\n");
    expect(attempt(files)).toHaveProperty("refused");
    files.set("progress.md", progress);
    files.set(pointer("1"), files.get(pointer("1")) + "  Only after staff approve\n");
    expect(attempt(files)).toHaveProperty("refused");
  });

  test("a phase pointer cannot hide an extra condition or evidence beside a deployment", () => {
    const files = specFiles([{ id: "1", done: true, deployed: "2026-11-01", tasks: [["Ship", true]] }]);
    expect(attempt(files)).toMatchObject({ phases: [{ deployed: "2026-11-01" }] });
    files.set("progress.md", files.get("progress.md")!.trimEnd() + " — staff sign-off required\n");
    expect(attempt(files)).toMatchObject({ refused: expect.stringContaining("staff sign-off") });
  });

  test("a checked phase with open work cannot silently reopen", () => {
    expect(attempt(specFiles([{ id: "1", done: true, tasks: ["Ship"] }]))).toHaveProperty("refused");
  });
});

describe("planJoin on the Nov 11 copies", () => {
  const { base, trees } = november11();
  const plan = joined({ base, trees });
  const phase = (id: string) => plan.phases.find((doc) => doc.id === id);

  test("every phase main has, in main's order, with main's commit as the join point", () => {
    expect(plan.spec).toEqual({
      name: SPEC,
      planVersion: 1,
      phases: ["1", "2", "3", "4", "5", "6", "6a", "7", "8", "9", "10"],
      joinedAt: JOINED_AT,
      joinedFrom: base.head,
      layout: 4,
    });
  });

  test("a phase done in one tree is done, with that tree's head as evidence", () => {
    expect(phase("2")?.tasks).toEqual([
      { id: "2.1", text: "2 one", done: true, evidence: "0651e4e000000000000000000000000000000000" },
      { id: "2.2", text: "2 two", done: true, evidence: "0651e4e000000000000000000000000000000000" },
    ]);
    expect(plan.recorded).toContain("phase 2 is done in tree pr-a and open on main; recorded as done (0651e4e)");
  });

  test("a tick's own evidence wins over the tree's head", () => {
    expect(phase("3")?.tasks[0]).toEqual({ id: "3.1", text: "3 one", done: true, evidence: "`9f1c2d3`" });
    expect(plan.recorded).toContain("phase 3: 3.1 done in tree pr-b and open on main; recorded as done (ccccccc)");
  });

  test("ticks on main keep main's head; phases only on main are added; nothing is left over", () => {
    expect(phase("1")?.tasks.every((task) => task.done && task.evidence === base.head)).toBe(true);
    expect(phase("6a")?.tasks.map((task) => task.id)).toEqual(["6a.1", "6a.2"]);
    expect(phase("10")?.file).toBe(pointer("10"));
    expect(plan.left).toEqual([]);
  });

  test("every document it builds passes the record's validator", () => {
    expect(validateRecordDoc(specDocPath(SPEC), plan.spec)).toEqual([]);
    expect(plan.phases.flatMap((doc) => validateRecordDoc(phaseDocPath(SPEC, doc.id), doc))).toEqual([]);
  });

  test("a phase document carries its title, outcome sentence and prose file", () => {
    expect(phase("6a")).toMatchObject({ id: "6a", title: "P6a", outcome: "phase 6a ships.", file: pointer("6a"), code: true });
  });
});

describe("planJoin matches tasks by text", () => {
  const base = copyOf("main", "a".repeat(40), specFiles([{ id: "1", tasks: ["Alpha", "Beta", "Gamma"] }]));

  test("a tree that inserted a task above a ticked one ticks the right task and lists the insertion", () => {
    const tree = copyOf("pr-a", "d".repeat(40), specFiles([{ id: "1", tasks: ["Alpha", "Inserted", ["Beta", true], "Gamma"] }]));
    const plan = joined({ base, trees: [tree] });
    expect(plan.phases[0]?.tasks.map((task) => [task.id, task.text, task.done])).toEqual([
      ["1.1", "Alpha", false],
      ["1.2", "Beta", true],
      ["1.3", "Gamma", false],
    ]);
    expect(plan.left).toEqual(['phase 1: "Inserted" in tree pr-a matches no task on main; not added']);
  });

  test("a task matching two tasks is listed and left open", () => {
    const twice = copyOf("main", "a".repeat(40), specFiles([{ id: "1", tasks: ["Same", "Same"] }]));
    const tree = copyOf("pr-a", "d".repeat(40), specFiles([{ id: "1", tasks: [["Same", true], "Same"] }]));
    const plan = joined({ base: twice, trees: [tree] });
    expect(plan.phases[0]?.tasks.map((task) => task.done)).toEqual([false, false]);
    expect(plan.left).toEqual(['phase 1: "Same" in tree pr-a matches 2 tasks (1.1, 1.2); left open']);
  });

  test("a tick whose note isn't evidence still matches its task", () => {
    const tree = copyOf("pr-a", "d".repeat(40), specFiles([{ id: "1", tasks: ["Alpha", ["Beta — done by hand", true], "Gamma"] }]));
    expect(joined({ base, trees: [tree] }).phases[0]?.tasks[1]).toEqual({ id: "1.2", text: "Beta", done: true, evidence: "d".repeat(40) });
  });
});

describe("planJoin and phases only in a tree", () => {
  const base = copyOf("main", "a".repeat(40), specFiles([{ id: "1", tasks: ["A"] }, { id: "2", tasks: ["B"] }]));
  const tree = copyOf("pr-a", "d".repeat(40), specFiles([{ id: "1", tasks: ["A"] }, { id: "1a", tasks: ["X"] }, { id: "2", tasks: ["B"] }]));

  test("is listed, not added, when its file is not on the default branch", () => {
    const plan = joined({ base, trees: [tree] });
    expect(plan.spec.phases).toEqual(["1", "2"]);
    expect(plan.left).toEqual(["phase 1a is only in tree pr-a and its file is not on main; not added"]);
  });

  test("is added after the phase it follows in that tree when its file is on the default branch", () => {
    const plan = joined({ base, trees: [tree], onBase: (path) => path === pointer("1a") });
    expect(plan.spec.phases).toEqual(["1", "1a", "2"]);
    expect(plan.left).toEqual([]);
  });
});

describe("planJoin keeps phase marks", () => {
  test("deployed day, due day, PR group and gate come across", () => {
    const files = specFiles([
      { id: "1", done: true, deployed: "2026-11-01", edges: "needs: []\npr: A", tasks: [["A", true]] },
      { id: "2", edges: "needs: [1]\npr: B\ndue: 2026-12-01\ngate: design\ncode: false", tasks: ["Gate: design agreed"] },
    ]);
    const plan = joined({ base: copyOf("main", "a".repeat(40), files), trees: [] });
    expect(plan.phases[0]).toMatchObject({ deployed: "2026-11-01", pr: "A", needs: [] });
    expect(plan.phases[1]).toMatchObject({ needs: ["1"], pr: "B", due: "2026-12-01", gate: "design", code: false });
    expect(plan.phases[1]?.tasks[0]).toEqual({ id: "2.1", text: "Gate: design agreed", done: false, gate: true });
  });

  test("a plan whose edges don't resolve is refused", () => {
    const files = specFiles([{ id: "1", edges: "needs: [7]", tasks: ["A"] }]);
    expect(planJoin({ spec: SPEC, joinedAt: JOINED_AT, onBase: () => false, base: copyOf("main", "a".repeat(40), files), trees: [] })).toEqual({
      refused: `${SPEC}'s plan has problems: phase 1 needs 7, which is not a phase of ${SPEC}`,
    });
  });
});

test("implicit order skips setup for builders before and after join, explicit waits remain", () => {
  for (const partial of [false, true]) for (const explicit of [false, true]) {
    const base = copyOf("main", "base", specFiles([
      { id: "1", edges: "work: code" + (partial ? "\nneeds: []" : ""), tasks: ["Build"] },
      { id: "2", edges: "work: setup", tasks: ["Configure"] },
      { id: "3", edges: "work: code" + (explicit ? '\nneeds: [2]\nwhy: { "2": "credentials" }' : ""), tasks: ["Use"] },
    ]));
    const plan = joined({ base, trees: [] });
    for (const state of [base.state, joinedSpecState(base.state.spec, () => undefined, plan)]) {
      expect(needsOf(state, state.phases[2]!)).toEqual(explicit ? ["2"] : ["1"]);
      state.phases[0]!.done = true;
      if (explicit) expect(readySet(state, new Map()).waiting[0]?.reasons[0]).toContain("credentials");
      expect(readySet(state, new Map()).ready.map(p => p.id)).toEqual(explicit ? ["2"] : ["3", "2"]);
    }
  }
});

test("a worktree cannot silently drop an obligation or reopen a completed task during join", () => {
  const base = copyOf("main", "base", specFiles([{ id: "1", tasks: [["A", true], "B"] }]));
  for (const tasks of [["B"], ["A", "B"]]) {
    const tree = { ...copyOf("tree", "head", specFiles([{ id: "1", tasks }])), baseline: base.state };
    const result = planJoin({ spec: SPEC, base, trees: [tree], joinedAt: JOINED_AT, onBase: () => true });
    expect(result).toMatchObject({ refused: expect.stringContaining("A") });
  }
});

test("an inherited release cannot close reopened work or mask competing fresh evidence", () => {
  const base = copyOf("main", "base", specFiles([{ id: "1", tasks: ["A", "B"] }]));
  const released = { id: "1", done: true, deployed: "2026-12-24" };
  const baseline = copyOf("old", "old", specFiles([{ ...released, tasks: [["A — 2026-12-24", true], ["B", true]] }])).state;
  const edit = (day: string) => ({ baseline, ...copyOf("branch", day, specFiles([
    { ...released, tasks: [[`B — ${day}`, true], ["A — 2026-12-24", true]] },
  ])) });
  const first = edit("2026-12-25");
  const phase = joined({ base, trees: [first] }).phases[0]!;
  expect(phase.deployed).toBeUndefined();
  expect(phase.tasks).toEqual([
    { id: "1.1", text: "A", done: false },
    { id: "1.2", text: "B", done: true, evidence: "2026-12-25" },
  ]);
  const conflict = planJoin({ spec: SPEC, base, trees: [first, edit("2026-12-26")], joinedAt: JOINED_AT, onBase: () => true });
  expect(conflict).toMatchObject({ refused: expect.stringContaining("B") });
});

test("join leaves incompatible ticks and deployment marks in their own tree", () => {
  for (const [primary, other] of [["code", "setup"], ["setup", "code"], ["check", "ask"], ["design\ngate: design", "design\ngate: outward"]]) {
    const base = copyOf("main", "base", specFiles([{ id: "1", edges: "work: " + primary, tasks: ["Prepare"] }]));
    const tree = copyOf("branch", "extra", specFiles([{ id: "1", edges: "work: " + other, deployed: "2026-12-24", tasks: [["Prepare", true]] }]));
    const plan = joined({ base, trees: [tree] });
    expect(plan.phases[0]?.tasks[0]?.done).toBe(false);
    expect(plan.phases[0]?.deployed).toBeUndefined();
    expect(plan.left.join()).toContain("branch");
  }
});

test("a deployed copy without the matching approval cannot supply proof", () => {
  const base = copyOf("main", "base", specFiles([{ id: "1", tasks: ["Gate: Agree design", "Build"] }]));
  for (const approvals of [[], ["Gate: Other decision"]]) {
    const tree = copyOf("branch", "extra", specFiles([{ id: "1", tasks: [...approvals, ["Build", true]], deployed: "2026-12-24" }]));
    const plan = joined({ base, trees: [tree] });
    expect(plan.phases[0]?.deployed).toBeUndefined();
    expect(plan.phases[0]?.tasks[1]?.done).toBe(false);
    expect(plan.left.join()).toContain("branch");
  }
});
