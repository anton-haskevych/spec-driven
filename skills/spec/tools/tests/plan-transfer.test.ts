import { expect, test } from "bun:test";
import { specPrs } from "../plan/spec-prs";
import { readySet } from "../ready/ready-set";
import { joinedPhaseMarks } from "../plan/state-source";
import { specFixture } from "./board-factories";
import { joinedActivity } from "../board/joined-activity";
import { prGroups } from "../pr/groups";
import { joinedSpecState } from "../plan/state-source";
import { revise } from "./revised";
import { phaseDoc, prDoc, specDoc, task } from "./record-factories";

test("seven folded responsibilities retain their approvals and evidence without advertising the old PR", () => {
  const sources = Array.from({ length: 7 }, (_, i) => {
    const id = String(i + 1);
    return phaseDoc({ id, gate: "design", pr: "A", tasks: [
      task({ id: id + ".1", done: true, evidence: "abc on origin/old" }),
      task({ id: id + ".2", text: "Gate: Approve " + id, gate: true }),
    ] });
  });
  const phases = [...sources, phaseDoc({ id: "8", pr: "B" })];
  const spec = specDoc({ phases: phases.map(p => p.id) });
  const changes = sources.flatMap(({ id }) => [
    { moveRemainingTasks: { fromPhase: id, toPhase: "8" } },
    { retirePhase: { phase: id, replacedBy: "8", reason: "Combined approval work" } },
  ]);
  const plan = revise(new Map([["checkout", { spec, phases }]]), "checkout", changes).get("checkout")!;
  const state = joinedSpecState({ name: "checkout", dir: "." }, () => undefined, plan);
  expect(state.phases.map(p => p.id)).toEqual(["8"]);
  expect(prGroups(state).map(g => g.name)).toEqual(["B"]);
  expect(joinedActivity([plan], [], () => specPrs([prDoc()])).size).toBe(0);
  expect(plan.phases[7]?.tasks.filter(t => !t.done && t.gate).map(t => t.id)).toEqual(["1.2","2.2","3.2","4.2","5.2","6.2","7.2"]);
  expect(plan.phases[0]?.tasks).toEqual([sources[0]!.tasks[0]!]);
  const { node } = specFixture("checkout");
  node.phases = joinedPhaseMarks(plan);
  const consumer = joinedSpecState({ name: "site", dir: "." }, () => undefined, {
    spec: specDoc({ name: "site" }), phases: [phaseDoc({ needs: ["checkout#1"] })],
  });
  expect(readySet(consumer, new Map([["checkout", node]])).ready).toHaveLength(0);
});

test("a moved task waiting for publication does not satisfy a downstream phase", () => {
  const source = phaseDoc({ tasks: [task({ id: "2.1", done: true, unpushed: true })] });
  const consumer = phaseDoc({ id: "3", needs: ["1"] });
  const state = joinedSpecState({ name: "checkout", dir: "." }, () => undefined, {
    spec: specDoc({ phases: ["1","3"] }), phases: [source, consumer],
  });
  expect(readySet(state, new Map()).ready.map(p => p.id)).not.toContain("3");
});

test("a revision adds only explicitly classified work", () => {
  const plans = new Map([["checkout", { spec: specDoc(), phases: [phaseDoc()] }]]);
  const insert = (edges: object) => revise(plans, "checkout", [{ addPhase: { title: "Mockup", edges } }]);
  expect(() => insert({ code: false })).toThrow("say what kind");
  expect(insert({ work: "design" }).get("checkout")?.phases.at(-1)).toMatchObject({ work: "design", code: false });
});

test("conflicting redirects need a fresh reason and never copy a reason across kinds", () => {
  const phases = [phaseDoc({ tasks: [] }), phaseDoc({ id: "2", tasks: [] }), phaseDoc({ id: "3" }),
    phaseDoc({ id: "4", needs: ["1", "2"], why: { "1": "header", "2": "footer" } })];
  const plans = new Map([["checkout", { spec: specDoc({ phases: phases.map(p => p.id) }), phases }]]);
  const retire = ["1", "2"].map(phase => ({ retirePhase: { phase, replacedBy: "3", reason: "combined" } }));
  expect(() => revise(plans, "checkout", retire)).toThrow("why");
  const override = { setPhase: { phase: "4", fields: { why: { "3": "whole page" } } } };
  const next = revise(plans, "checkout", [...retire, override]);
  expect(next.get("checkout")?.phases[3]?.why).toEqual({ "3": "whole page" });
  phases[3] = phaseDoc({ id: "4", needs: ["1", "2", "3"], why: { "1": "header", "2": "footer", "3": "body" } });
  expect(revise(plans, "checkout", [override, ...retire]).get("checkout")?.phases[3]?.why).toEqual({ "3": "whole page" });
  phases[2] = phaseDoc({ id: "3", work: "setup", code: false });
  const changed = revise(plans, "checkout", retire.slice(0, 1));
  expect(changed.get("checkout")?.phases[3]?.why).toEqual({ "2": "footer", "3": "body" });
});
