import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { bannerLine } from "../plan/banner";
import { prepareActiveClaudePlan, selectedActivePlan } from "../runtime/claude/active-plan";
import { exactBanner, type JoinStep } from "../runtime/claude/active-plan-join";
import { previewPairedPlan, runPairedPlan } from "../runtime/codex/paired-plan";
import { strictRunner } from "./stub-runner";

test("an active selection tag cannot stand in for an observed Claude writer or authorize a join", async () => {
  const input = { kind: "active-claude-plan" } as const;
  const generation = crypto.randomUUID();
  const edit = { action: "plan", generation, command: "task", expectedTip: "a".repeat(40),
    intent: { action: "edit", spec: "checkout", phase: "1", task: "1.1", text: "Change" } } as const;
  const join = { action: "join", spec: "checkout", main: "a".repeat(40), generation, expectedTip: null,
    originKey: "c".repeat(64), defaultBranch: "main" } as const;
  expect(selectedActivePlan(input, edit)).toBeUndefined();
  let called = false;
  for (const request of [edit, join]) {
    expect((await previewPairedPlan(input, request)).ok).toBeFalse();
    expect((await runPairedPlan(input, request, async () => {
      called = true;
      return { ok: true, value: true };
    })).ok).toBeFalse();
  }
  expect(called).toBeFalse();
});

test("the plan request cannot carry caller identity, confirmation or board evidence", async () => {
  const request = { action: "edit", spec: "checkout", task: "Verify", text: "Test" } as const;
  for (const key of ["own", "selectionId", "caller", "approved", "expectedTip", "proposedAt", "generation", "turn", "read"]) {
    expect((await prepareActiveClaudePlan({ ...request, [key]: "other" })).ok).toBeFalse();
    const join = { action: "join", spec: request.spec, [key]: "other" } as const;
    expect((await prepareActiveClaudePlan(join)).ok).toBeFalse();
  }
});

test.each(["exact", "parent", "outside", "link", "text"])("the banner commit must match the preview (%s)", variation => {
  const main = "a".repeat(40);
  const sha = "b".repeat(40);
  const path = "docs/specs/alpha/progress.md";
  const line = bannerLine("2026-12-12");
  const text = "# Progress\n\n" + line + "\n";
  const step: JoinStep = {
    operation: { action: "join", spec: "alpha", main, defaultBranch: "main", originKey: "c".repeat(64),
      expectedTip: null, generation: crypto.randomUUID() },
    banner: { path, line, text, existing: false },
  };
  const git = ["git", "--no-replace-objects"];
  const runner = strictRunner([
    [[...git, "show", "-s", "--format=%P", sha], { stdout: variation === "parent" ? main + " " + sha : main }],
    [[...git, "diff", "--no-renames", "--name-only", "-z", main, sha, "--"],
      { stdout: path + "\0" + (variation === "outside" ? "other.md\0" : "") }],
    [[...git, "--literal-pathspecs", "ls-tree", sha, "--", path],
      { stdout: (variation === "link" ? "120000" : "100644") + " blob " + "b".repeat(40) + "\t" + path }],
    [[...git, "cat-file", "blob", sha + ":" + path], { stdout: variation === "text" ? text + "changed" : text }],
  ]);
  expect(exactBanner(gitAt("/fixture", runner), step, sha)).toBe(variation === "exact");
});
