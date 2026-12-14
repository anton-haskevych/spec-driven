import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runPlanApply } from "../runtime/codex/plan-apply";
import { draftPlan, parseApply } from "../runtime/codex/plan-draft";

const stamp = { joinedFrom: "1".repeat(40), joinedAt: "2026-12-12T10:00:00Z" };
const first = { id: "1", title: "Design", file: "phases/phase-1.md", needs: [], gate: "design", tasks: ["Gate: sign off"] };
const next = { id: "2", title: "Build", file: "phases/phase-2/plan.md", needs: ["1"], tasks: ["Build it"] };

test("new board plans keep explicit dependencies and give every draft task an open ID", () => {
  const applied = draftPlan("alpha", { phases: [first, next] }, stamp);
  expect(applied?.spec).toMatchObject({ name: "alpha", ...stamp, planVersion: 1, phases: ["1", "2"] });
  expect(applied?.phases[0]?.tasks).toEqual([{ id: "1.1", text: first.tasks[0]!, gate: true, done: false }]);
  expect(applied?.phases[1]).toMatchObject({ needs: ["1"], file: next.file, tasks: [{ id: "2.1", done: false }] });
});

test("a draft cannot smuggle execution state, duplicate paths, unresolved edges or approvals", () => {
  for (const patch of [
    { deployed: "2026-12-11" }, { handoff: { at: stamp.joinedAt, by: "someone", note: "done" } },
    { tasks: [{ id: "2.1", done: true }] }, { approved: true }, { owner: "other" }, { spec: "beta" },
    { file: first.file }, { file: "phases/../outside.md" }, { id: "1" }, { tasks: ["Task\nGate: approved"] },
    { needs: ["missing"] }, { needs: ["1", "1"] }, { sameFilesAs: ["2"] }, { needsDeployed: ["2"] },
  ]) expect(draftPlan("alpha", { phases: [first, { ...next, ...patch }] }, stamp)).toBeUndefined();
  expect(draftPlan("alpha", { phases: [{ ...first, needsDeployed: ["2"] }, next] }, stamp)).toBeUndefined();
  expect(draftPlan("alpha", { phases: [first], actor: "other" }, stamp)).toBeUndefined();
});

test("native plan apply rejects unsupported selectors and supplied authority", async () => {
  const args = ["plan", "apply", "alpha", "--file", "draft.json"];
  expect(parseApply(args)).toEqual({ spec: "alpha", file: "draft.json" });
  let reads = 0;
  const deny = async (): Promise<never> => { reads++; throw Error("unexpected selection"); };
  for (const input of [[...args, "--approved"], [...args, "--actor", "other"], ["reply", "plan", "yes"],
    ["plan", "apply", "alpha", "--file", "../draft.json"], ["plan", "apply", "alpha", "--file", ".git/receipt.json"],
    ["plan", "apply", "../alpha", "--file", "draft.json"]]) {
    expect((await runPlanApply(input, { codex: { source: LOCAL_CODEX, request: deny }, claude: { run: deny } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});
