import { describe, expect, test } from "bun:test";
import { applyPrune } from "../trees/remove-trees";
import { renderPruneSummaryLine } from "../trees/prune-render";
import { emptyFolder, strictRunner } from "./stub-runner";

describe("prune summary line", () => {
  test("a late refusal keeps the removed tree's branch and stops the rest of the batch", () => {
    const runner = strictRunner([
      ...emptyFolder("/trees/a", "/repo"),
      [["git", "-c", "status.showUntrackedFiles=normal", "worktree", "remove", "/trees/a"], {}],
    ]);
    const candidates = ["a", "b"].map((name) => ({ head: "a1", path: "/trees/" + name, branch: "feat/" + name, evidence: "in origin/main" }));
    const outcomes = applyPrune("/repo", runner, candidates, {
      beforeChange: (_, action) => action === "delete-branch" ? "writer protection: unavailable" : undefined, turnOn: () => ({ ok: true, value: () => {} }) });
    expect(runner.calls.filter((argv) => argv.includes("remove"))).toHaveLength(1);
    expect(runner.calls.some((argv) => argv.includes("/trees/b"))).toBeFalse();
    expect(renderPruneSummaryLine(outcomes, { candidates, strays: [] })).toBe(
      "Pruned 1 merged tree (a) · writer protection: unavailable · 1 branch kept (feat/a)",
    );
  });

  test("names at most ten trees, then counts the rest", () => {
    const outcomes = Array.from({ length: 12 }, (_, index) => ({ path: `/trees/t${index + 1}`, branch: `feat/t${index + 1}` }));
    expect(renderPruneSummaryLine(outcomes, { candidates: [], strays: [] })).toBe("Pruned 12 merged trees (t1, t2, t3, t4, t5, t6, t7, t8, t9, t10 +2 more)");
  });

  test("a removed tree whose branch git kept is counted apart", () => {
    const outcomes = [{ path: "/trees/a", branch: "feat/a", branchKept: "checked out elsewhere" }];
    expect(renderPruneSummaryLine(outcomes, { candidates: [], strays: [], prsUnchecked: "gh: not logged in" })).toBe("Pruned 1 merged tree (a) · 1 branch kept (feat/a) · PR merges not checked (gh: not logged in)");
  });
});
