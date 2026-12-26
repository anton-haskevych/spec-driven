import { historyText, fileHistory } from "../plan/revision/history";
import { expect, test } from "bun:test";
import { parsePhaseEdges } from "../core/phase-edges";
import { parseFrontmatter } from "../core/frontmatter";
import { planApply } from "../plan/apply";
import { guardedSpec } from "../plan/docs/release-checks";
import { specPlanProblems } from "../plan/docs/spec-plan";
import { planExport } from "../plan/export";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { addEdit } from "../plan/ops/add";
import { setEdit } from "../plan/ops/set";
import { splitEdit } from "../plan/ops/split";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { tickPlan } from "../plan/ops/tick";
import { planSourceOf } from "../plan/read-plans";
import { joinedPhaseMarks } from "../plan/state-source";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, specDoc, task } from "./record-factories";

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
  expect(add && phasesAfter(addEdit(add, "legacy")(plan())).at(-1)).toMatchObject({ needsMerged: ["1"], code: false });
});

test("a draft and an export carry the wait between the board and the files", () => {
  const draft = { phases: [{ id: "1", work: "code", title: "Build", file: "phases/1.md", needs: [], tasks: ["Build"] },
    { id: "1a", work: "setup", title: "Check", file: "phases/1a.md", needs: [], needsMerged: ["1"], code: false, tasks: ["Read the installed version"] }] };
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

function specPatch(intent: { spec: string; phase: string; fields: object } | { spec: string; tasks: string[]; to: string }, phases = [phaseDoc(), phaseDoc({ id: "2" })], layout = 4) {
  const row = "fields" in intent ? PLAN_INTENTS.set.plan(intent) : PLAN_INTENTS.move.plan(intent);
  const planned = row(viewOf(joinedDocs("checkout", phases, { layout })));
  if (!("ops" in planned)) return planned;
  return planned.ops.find(op => op.path === specDocPath("checkout"));
}

test("only the spec that waits for a merge moves above the layout older plugins read", () => {
  expect(specPatch({ spec: "checkout", phase: "2", fields: { needsMerged: ["1"] } })).toMatchObject({ patch: { layout: 5 } });
  expect(specPatch({ spec: "checkout", phase: "2", fields: { needsDeployed: ["1"] } })).not.toHaveProperty("patch.layout");
  // A code task that becomes a release check: an older clone could still replay its commit into it.
  const check = phaseDoc({ id: "2", code: false, needsDeployed: ["1"], tasks: [] });
  expect(specPatch({ spec: "checkout", tasks: ["1.1"], to: "2" }, [phaseDoc(), check])).toMatchObject({ patch: { layout: 5 } });
  expect(specPatch({ spec: "checkout", phase: "2", fields: { needsMerged: ["1"] } }, undefined, 1)).toEqual({ refused: expect.stringContaining("still on board layout 1") });
  expect(guardedSpec(specDoc({ layout: 5 }), [phaseDoc()]).layout).toBe(5);
});

test("this version reads and writes a spec at the raised layout", () => {
  const view = viewOf(joinedDocs("checkout", [phaseDoc(), phaseDoc({ id: "2", needsMerged: ["1"] })], { layout: 5 }));
  expect(planSourceOf({ kind: "read", view, live: true }).marks("checkout")).toHaveLength(2);
  const tick = tickPlan({ spec: "checkout", phase: "1", task: "1.1", evidence: "c".repeat(40) + " on origin/feat/test", at: "2026-12-22T09:00:00Z", tree: "t" })(view);
  expect(tick).toMatchObject({ ops: [{ path: phaseDocPath("checkout", "1") }] });
});

test("split, export and revision history retain wait reasons, work and gate", () => {
  const original = phaseDoc({ id: "2", work: "design", code: false, gate: "design", needs: ["1"], why: { "1": "schema" } });
  const phases = phasesAfter(splitEdit({ spec: "checkout", id: "2", titles: ["Mockup"], items: [[1]] })(plan([phaseDoc(), original])));
  const part = phases.at(-1)!;
  const expected = { work: "design", code: false, gate: "design", why: { "1": "schema" } };
  expect(part).toMatchObject(expected);
  const revised = plan(phases);
  const files = planExport(revised, { progress: "", phases: [{ pointer: part.file, text: "# Part\n" }] }, false).files;
  expect(parseFrontmatter(files.find(f => f.pointer === part.file)!.text)).toMatchObject({ data: expected });
  expect(fileHistory(() => historyText(revised))?.phases.at(-1)).toMatchObject(expected);
});

test("moving an open setup task into code raises only that spec's writer floor", () => {
  const phases = [phaseDoc({ work: "setup", code: false }), phaseDoc({ id: "2" })];
  expect(specPatch({ spec: "checkout", tasks: ["1.1"], to: "2" }, phases)).toMatchObject({ patch: { layout: 7 } });
});
