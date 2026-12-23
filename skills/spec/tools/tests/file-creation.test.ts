import { expect, test } from "bun:test";
import { creationPhase, preservesDecisions } from "../plan/file-creation";

const first = "phases/phase-1-price.md";

test("approval preserves earlier relationships and routing decisions exactly", () => {
  const prep = { "part-of": "shop", supersedes: ["pricing"], ship: "hold-for-review", focus: "must", owner: "Ana" };
  const plan = { ...prep, status: "draft" };
  expect(preservesDecisions(prep, plan)).toBeTrue();
  for (const key of Object.keys(prep)) expect(preservesDecisions(prep, { ...plan, [key]: undefined }), key).toBeFalse();
});

test("only direct phase documents and folder plans participate in review", () => {
  for (const path of [first, "phases/phase-2-post/plan.md"]) expect(creationPhase(path)).toBeTrue();
  for (const path of ["phases/../plan.md", "phases/phase-2/other.md", "phases/a/b/plan.md", "ledger/task.md"])
    expect(creationPhase(path)).toBeFalse();
});
