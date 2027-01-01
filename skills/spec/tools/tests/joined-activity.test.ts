import { describe, expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { specPrs } from "../plan/spec-prs";
import { phaseDoc, prDoc, specDoc, task } from "./record-factories";

const SHA = "0651e4e0651e4e0651e4e0651e4e0651e4e0651e";
const trees = [
  { path: "/trees/pr-a", branch: "feat/alpha-pr-a" },
  { path: "/trees/pr-b", branch: "feat/alpha-pr-b" },
];
const plan = (...phases: ReturnType<typeof phaseDoc>[]) => ({ spec: specDoc({ name: "alpha", phases: phases.map((phase) => phase.id) }), phases });

describe("joinedActivity", () => {
  test("a task done on origin/<branch> puts its open phase in progress in that branch's tree", () => {
    const phase = phaseDoc({ id: "2", tasks: [task({ id: "2.1", done: true, evidence: `${SHA} on origin/feat/alpha-pr-b` }), task({ id: "2.2" })] });
    expect(joinedActivity([plan(phase)], trees)).toEqual(new Map([["alpha#2", { tickedIn: [], wipIn: ["/trees/pr-b"] }]]));
  });

  test("a finished phase, evidence without a branch, and a branch with no tree add nothing", () => {
    const finished = phaseDoc({ id: "1", tasks: [task({ id: "1.1", done: true, evidence: `${SHA} on origin/feat/alpha-pr-a` })] });
    const noBranch = phaseDoc({ id: "2", tasks: [task({ id: "2.1", done: true, evidence: SHA }), task({ id: "2.2" })] });
    const noTree = phaseDoc({ id: "3", tasks: [task({ id: "3.1", done: true, evidence: `${SHA} on origin/feat/gone` }), task({ id: "3.2" })] });
    expect(joinedActivity([plan(finished, noBranch, noTree)], trees)).toEqual(new Map());
  });

  test("two tasks from the same tree name it once", () => {
    const phase = phaseDoc({ id: "2", tasks: [
      task({ id: "2.1", done: true, evidence: `${SHA} on origin/feat/alpha-pr-a` }),
      task({ id: "2.2", done: true, evidence: `${SHA} on origin/feat/alpha-pr-a` }),
      task({ id: "2.3" }),
    ] });
    expect(joinedActivity([plan(phase)], trees).get("alpha#2")?.wipIn).toEqual(["/trees/pr-a"]);
  });

  describe("a built phase (every task done)", () => {
    const built = phaseDoc({ id: "2", pr: "A", tasks: [task({ id: "2.1", done: true, evidence: `${SHA} on origin/feat/alpha-pr-a` })] });
    const docs = (doc: ReturnType<typeof prDoc>) => () => specPrs([doc]);

    test("with its PR not opened, stays in flight in its group's tree and asks for the PR", () => {
      expect(joinedActivity([plan(built)], trees, docs(prDoc({ group: "A", branch: "feat/alpha-pr-a" }))).get("alpha#2")).toEqual({ tickedIn: ["/trees/pr-a"], wipIn: [], built: { prGroup: "A", prNotOpened: true } });
    });

    test("with its PR open, stays in flight until the PR merges", () => {
      const open = prDoc({ group: "A", branch: "feat/alpha-pr-a", number: 9, state: "green" });
      expect(joinedActivity([plan(built)], trees, docs(open)).get("alpha#2")?.built).toEqual({ prGroup: "A", prNotOpened: false });
      expect(joinedActivity([plan(built)], trees, docs({ ...open, state: "merged" })).size).toBe(0);
    });

    test("in spec-branch mode a built lane phase stays in flight without asking for its own PR; a ship-alone group still asks", () => {
      const mode = { specBranch: { cutFrom: SHA, shipAlone: ["D"] } };
      const alone = phaseDoc({ id: "3", pr: "D", tasks: [task({ id: "3.1", done: true, evidence: `${SHA} on origin/feat/alpha-pr-d` })] });
      const inMode = { spec: specDoc({ name: "alpha", phases: ["2", "3"], ...mode }), phases: [built, alone] };
      const prs = () => specPrs([prDoc({ group: "A", branch: "feat/alpha-pr-a" }), prDoc({ group: "D", branch: "feat/alpha-pr-d" })]);
      const activity = joinedActivity([inMode], trees, prs);
      expect(activity.get("alpha#2")?.built).toEqual({ prGroup: "A", prNotOpened: false });
      expect(activity.get("alpha#3")?.built).toEqual({ prGroup: "D", prNotOpened: true });
    });

    test("default branch evidence alone needs no PR, but a feature task still does", () => {
      const moved = task({ id: "2.2", done: true, evidence: SHA + " on origin/trunk · moved to another plan" });
      const pending = docs(prDoc({ group: "A", branch: "feat/alpha-pr-a" }));
      const activity = (tasks: typeof built.tasks) => joinedActivity([plan({ ...built, tasks })], trees, pending, "trunk");
      expect(activity([moved]).size).toBe(0);
      expect(activity([moved, ...built.tasks]).get("alpha#2")?.built?.prNotOpened).toBeTrue();
    });

    test("finished at join (bare sha, nothing opened) is history, not in flight", () => {
      const atJoin = phaseDoc({ id: "2", pr: "A", tasks: [task({ id: "2.1", done: true, evidence: SHA })] });
      expect(joinedActivity([plan(atJoin)], trees, docs(prDoc({ group: "A", branch: "feat/alpha-pr-a" }))).size).toBe(0);
    });
  });
});
