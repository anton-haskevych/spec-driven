import { expect, test } from "bun:test";
import { parsePhaseEdges } from "../core/phase-edges";
import { parseFrontmatter } from "../core/frontmatter";
import { planApply } from "../plan/apply";
import { specPlanProblems } from "../plan/docs/spec-plan";
import { planExport } from "../plan/export";
import { addEdit } from "../plan/ops/add";
import { setEdit } from "../plan/ops/set";
import { splitEdit } from "../plan/ops/split";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { joinedPhaseMarks } from "../plan/state-source";
import { phaseDoc, specDoc, task } from "./record-factories";

const plan = (phases = [phaseDoc(), phaseDoc({ id: "2", needsMerged: ["1"], tasks: [task({ id: "2.1" }), task({ id: "2.2" })] })]) =>
  ({ spec: specDoc({ phases: phases.map(p => p.id) }), phases });

function phasesAfter(edit: ReturnType<ReturnType<typeof setEdit>>) {
  if (!("phases" in edit)) throw Error(JSON.stringify(edit));
  return edit.phases;
}

test("a merge wait survives an unrelated edit, a split and an explicit change", () => {
  const titled = phasesAfter(setEdit({ spec: "checkout", phase: "2", fields: { title: "Check" } })(plan()));
  expect(titled[1]?.needsMerged).toEqual(["1"]);
  const split = phasesAfter(splitEdit({ spec: "checkout", id: "2", titles: ["Rest"], items: [[2]] })(plan()));
  expect(split.map(p => [p.id, p.needsMerged])).toEqual([["1", undefined], ["2", ["1"]], ["2a", ["1"]]]);
  const cleared = phasesAfter(setEdit({ spec: "checkout", phase: "2", fields: { needsMerged: [] } })(plan()));
  expect(cleared[1]).not.toHaveProperty("needsMerged");
});

test("a queued change keeps the merge wait it asked for", () => {
  const set = { spec: "checkout", phase: "1", fields: { needsMerged: ["2"] } };
  expect(PLAN_INTENTS.set.read(set)).toEqual(set);
  const add = PLAN_INTENTS.add.read({ spec: "checkout", title: "Verify", tasks: [], edges: { needsMerged: ["1"], code: false } });
  expect(add && phasesAfter(addEdit(add)(plan())).at(-1)).toMatchObject({ needsMerged: ["1"], code: false });
});

test("a draft and an export carry the wait between the board and the files", () => {
  const draft = { phases: [{ id: "1", title: "Build", file: "phases/1.md", needs: [], tasks: ["Build"] },
    { id: "1a", title: "Check", file: "phases/1a.md", needs: [], needsMerged: ["1"], code: false, tasks: ["Read the installed version"] }] };
  const applied = planApply("checkout", draft, { joinedAt: "2026-12-22T09:00:00-08:00", joinedFrom: "base" });
  if ("problems" in applied) throw Error(applied.problems.join());
  const exported = planExport(applied, { progress: "# Checkout\n", phases: [{ pointer: "phases/1a.md", text: "# Phase 1a — Check\n" }] }, false);
  const file = exported.files.find(f => f.pointer === "phases/1a.md")?.text ?? "";
  const parsed = parseFrontmatter(file);
  expect(parsePhaseEdges(parsed.kind === "ok" ? parsed.data : undefined)).toMatchObject({ declared: true, needsMerged: ["1"] });
});

test("an unknown producer is named instead of dropped", () => {
  const { spec, phases } = plan([phaseDoc({ needsMerged: ["9"] })]);
  expect(specPlanProblems(spec, phases)).toEqual(["phase 1 needs-merged 9, which is not a phase of checkout"]);
});

test("a deployment date does not hide a task added afterwards", () => {
  const [mark] = joinedPhaseMarks(plan([phaseDoc({ deployed: "2026-12-01" })]));
  expect(mark).toMatchObject({ deployed: true, openAfterDeploy: true });
});
