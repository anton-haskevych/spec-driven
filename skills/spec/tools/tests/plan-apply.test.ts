import { describe, expect, test } from "bun:test";
import { planApply } from "../plan/apply";

const AT = { joinedAt: "2026-11-12T10:00:00-08:00", joinedFrom: "c".repeat(40) };
const phase = (overrides: Record<string, unknown> = {}) => ({ work: "code", id: "1", title: "Schema", outcome: "The schema exists.", file: "phases/phase-1-schema.md", needs: [], tasks: ["Write it", "Gate: design agreed with Anton"], ...overrides });

describe("planApply", () => {
  test("a draft becomes the spec and its phases, task ids <phase>.<n>, Gate: tasks marked", () => {
    const planned = planApply("alpha", { phases: [phase(), phase({ id: "2", title: "API", file: "phases/phase-2-api.md", needs: ["1"], pr: "A", tasks: ["Route"] })] }, AT);
    if ("problems" in planned) throw new Error(planned.problems.join("; "));
    expect(planned.spec).toEqual({ name: "alpha", planVersion: 1, phases: ["1", "2"], ...AT, layout: 4 });
    expect(planned.phases[0]?.tasks).toEqual([{ id: "1.1", text: "Write it", done: false }, { id: "1.2", text: "Gate: design agreed with Anton", done: false, gate: true }]);
    expect(planned.phases[1]).toMatchObject({ id: "2", needs: ["1"], pr: "A", code: true, tasks: [{ id: "2.1", text: "Route", done: false }] });
  });

  test("edges must be explicit, and refs and cycles must resolve", () => {
    const { needs: _, ...noNeeds } = phase();
    expect(planApply("alpha", { phases: [noNeeds] }, AT)).toEqual({ problems: ["phase 1: needs must be a list of strings, e.g. needs: [\"Vercel*\"]"] });
    const cycle = planApply("alpha", { phases: [phase({ needs: ["2"] }), phase({ id: "2", file: "phases/phase-2.md", needs: ["1", "9"] })] }, AT);
    expect(cycle).toEqual({ problems: ["phase 2 needs 9, which is not a phase of alpha", "needs cycle: 1 → 2 → 1"] });
  });

  test("a draft that isn't a list of phases, or repeats an id, is refused with what is wrong", () => {
    expect(planApply("alpha", { phases: [] }, AT)).toEqual({ problems: ["the draft has no phases"] });
    expect(planApply("alpha", [], AT)).toEqual({ problems: ["the draft must be an object with a phases list"] });
    expect(planApply("alpha", { phases: [phase(), phase()] }, AT)).toEqual({ problems: ["phase id 1 appears twice"] });
    expect(planApply("alpha", { phases: [phase({ tasks: ["ok", 3] })] }, AT)).toEqual({ problems: ["phase 1: tasks must be a list of task texts"] });
  });
});

test("a new draft says its kind before any legacy code default", () => {
  for (const fields of [{ work: undefined }, { work: "future", code: false }, { work: "setup", code: true }]) {
    expect(planApply("alpha", { phases: [phase(fields)] }, AT)).toHaveProperty("problems");
  }
  expect(planApply("alpha", { phases: [phase({ work: "setup" })] }, AT)).toMatchObject({ phases: [{ work: "setup", code: false }] });
});

test("builders explain setup waits and cannot wait for its release, including ranges", () => {
  const build = (edges: object, work = "code") => planApply("alpha", { phases: [
    phase({ work: "setup" }), phase({ id: "2" }), phase({ id: "3", work, ...edges }),
  ] }, AT);
  expect(build({ needs: ["1"] })).toEqual({ problems: [expect.stringContaining("say what the code takes")] });
  expect(build({ needs: ["1"], why: { "1": "   " } }, "design")).toHaveProperty("problems");
  expect(build({ needs: ["1-2"], why: { "1-2": "endpoint" } }, "design")).toHaveProperty("spec");
  expect(build({ needsMerged: ["1-2"] })).toEqual({ problems: [expect.stringContaining("use needs")] });
  expect(build({ needsDeployed: ["1"] })).toEqual({ problems: [expect.stringContaining("use needs")] });
  expect(build({ needs: ["1"] }, "ask")).toHaveProperty("spec");
});

test("a new check must decide another phase, not merely share its files", () => {
  const check = phase({ work: "check", tasks: ["Identify source"] });
  const draft = (edges: object) => planApply("alpha", { phases: [check, phase({ id: "2", ...edges })] }, AT);
  expect(draft({ sameFilesAs: ["1"] })).toEqual({ problems: [expect.stringContaining("answer changes nothing")] });
  expect(draft({ needs: ["1"], why: { "1": "source" } })).toHaveProperty("spec");
});

test("a comparison that the user asked for stands alone, and a label turns no idle check into one", () => {
  const alone = (work: string) => planApply("alpha", { phases: [phase({ work, tasks: ["Compare both readers and recommend one [D1]"] })] }, AT);
  expect(alone("design")).toHaveProperty("spec");
  expect(alone("check")).toEqual({ problems: [expect.stringContaining("answer changes nothing")] });
});

test("the board draft in the authoring template applies as written", async () => {
  const template = await Bun.file(new URL("../../references/templates.md", import.meta.url)).text();
  const draft = template.split("```json")[1]!.split("```")[0]!;
  const result = planApply("alpha", JSON.parse(draft), AT);
  if ("problems" in result) throw Error(result.problems.join("; "));
  const check = result.phases.find(phase => phase.work === "check");
  if (!check) throw Error("Show which observation decides the importer");
  const importer = result.phases.find(phase => phase.work === "code");
  const design = result.phases.find(phase => phase.work === "design");
  expect(design).toMatchObject({ gate: "design", tasks: expect.arrayContaining([expect.objectContaining({ gate: true, done: false })]) });
  const sample = result.phases.find(phase => phase.work === "setup" && !phase.gate);
  const pilot = result.phases.find(phase => phase.work === "ask");
  if (!sample || !pilot) throw Error("Show a build input and a release-only answer");
  expect(design?.needs).toContain(sample.id);
  expect(design?.why?.[sample.id]).toMatch(/columns/i);
  expect(result.phases.find(phase => phase.gate === "outward")?.needs).toContain(pilot.id);
  expect(importer?.needs).not.toContain(pilot.id);
  expect(importer?.needs).toContain(design?.id);
  expect(importer?.tasks.some(task => task.gate)).toBe(false);
  expect(result.phases.find(phase => phase.gate === "outward")).toMatchObject({ work: "setup", needsDeployed: [importer?.id] });
  expect(importer?.needs).toContain(check.id);
  expect(importer?.why?.[check.id]).toMatch(/date format/i);
});
