import { expect, test } from "bun:test";
import { planProblem } from "../plan/progress";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_LAYOUT, WORK_PROOF_LAYOUT } from "../record/layout";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";

test("only supported joined layouts with a complete and unique phase list can be reported", () => {
  const name = "checkout";
  const problem = (layout: number, phases: string[] = ["1"]) => {
    const docs = joinedDocs(name, [phaseDoc()], { layout, phases });
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
    return planProblem(plans, [{ name, dir: "/fixture" }]);
  };
  for (let layout = 1; layout <= WORK_PROOF_LAYOUT; layout++) expect(problem(layout)).toBeUndefined();
  expect(problem(WORK_PROOF_LAYOUT + 1)).toContain("unsupported board layout");
  expect(problem(RECORD_LAYOUT, ["1", "1"])).toContain("unreadable board plan");
  expect(problem(RECORD_LAYOUT, ["1", "2"])).toContain("unreadable board plan");
});
