import { expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { prGroups } from "../pr/groups";
import { joinedSpecState } from "../plan/state-source";
import { revise } from "../plan/revision/transfer";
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
  expect(joinedActivity([plan], [], () => [prDoc()]).size).toBe(0);
  expect(plan.phases[7]?.tasks.filter(t => !t.done && t.gate).map(t => t.id)).toEqual(["1.2","2.2","3.2","4.2","5.2","6.2","7.2"]);
  expect(plan.phases[0]?.tasks).toEqual([sources[0]!.tasks[0]!]);
});
