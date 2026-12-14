import { expect, test } from "bun:test";
import type { LaneRequest, LaneReview } from "../publish/managed-lane";
import { staleSpecLease } from "../publish/lane-rejection";
import { gateSteps } from "../publish/managed-lane-checks";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { laneQuestion, laneRequest, runLaneRequest } from "../runtime/codex/lane-request";

test("only bound local lane preparation can run, including with historical reply syntax", async () => {
  expect(laneRequest(["merge-back", "checkout"])).toEqual({ spec: "checkout", reply: false });
  expect(laneRequest(["reply", "merge-back", "checkout"])).toEqual({ spec: "checkout", reply: true });
  for (const args of [[], ["merge-back"], ["merge-back", "../checkout"], ["merge-back", "checkout", "--push"],
    ["reply", "merge-back", "checkout", "--push"], ["merge-back", "checkout", "yes"], ["reply", "phase", "checkout"],
    ["publish-lane", "checkout"], ["reply", "publish-lane", "checkout"],
    ["merge-back", "checkout", JSON.stringify({ head: "a".repeat(40), passed: ["unit"] })]]) {
    expect(laneRequest(args)).toBeUndefined();
    expect((await runLaneRequest(args)).ok).toBeFalse();
  }
});

function laneFixture() {
  const request: LaneRequest = {
    spec: "checkout", phase: "1", head: "a".repeat(40), recordHead: "b".repeat(40),
    docs: "main", group: "A", expected: { originKey: "internal-claim" }, defaultBranch: "main",
  };
  const review: LaneReview = {
    candidate: "f".repeat(40), branch: "feat/checkout-pr-a", specBranch: "feat/checkout", head: request.head, tree: "c".repeat(40),
    changes: ["src/a.ts", "src/line\nend"], gates: ["check units", "check build"],
    tips: { lane: null, spec: "d".repeat(40), main: "e".repeat(40) },
  };
  return { request, review };
}

test("historical receipt reconstruction identifies changes without printing claim state", () => {
  const { request, review } = laneFixture();
  const text = laneQuestion(request, review, "/work", "preview");
  for (const part of [review.head, review.tree, review.tips.spec, review.tips.main, review.branch, review.specBranch,
    JSON.stringify(review.changes), JSON.stringify(review.gates), "Keep the claim", "No push", "Yes, prepare the local merge"])
    expect(text).toContain(part);
  expect(text).not.toContain("internal-claim");
});

test("lane actions cannot discover a host or send through an unbound request", async () => {
  for (const action of ["merge-back", "publish-lane"]) {
    for (const args of [[action, "checkout"], ["reply", action, "checkout"], [action, "checkout", "passed"]])
      expect((await runCoordinationRequest(args)).ok).toBeFalse();
  }
});

test("ordered gate tasks require a trusted mapping for every step", () => {
  const text = "## unit\n- [ ] test\n- [ ] lint\n## full\n- [ ] build";
  const commands = new Map([["test", ["run", "test"]], ["lint", ["run", "lint"]], ["build", ["run", "build"]]]);
  expect(gateSteps(text, ["full", "unit"], commands)?.map(row => row.task)).toEqual(["build", "test", "lint"]);
  for (const gates of [[], ["missing"], ["unit", "absent"]]) expect(gateSteps(text, gates, commands)).toBeUndefined();
  commands.delete("lint");
  expect(gateSteps(text, ["unit"], commands)).toBeUndefined();
});

test("only an exact atomic stale spec lease permits rebuilding", () => {
  const spec = "refs/heads/feat/a";
  const refs = ["abc:refs/heads/feat/a-pr-a", "abc:" + spec];
  const sibling = "!\t" + refs[0] + "\t[rejected] (atomic push failed)";
  const stale = "!\t" + refs[1] + "\t[rejected] (stale info)";
  const check = (rows: string[], code = 1) =>
    staleSpecLease({ stdout: ["To origin", ...rows, "Done", ""].join("\n"), stderr: "", code }, refs, spec);
  expect(check([sibling, stale])).toBeTrue();
  expect(check([sibling, stale], 0)).toBeFalse();
  for (const rows of [[stale], [stale, stale], [sibling, stale.replace("abc", "def")],
    [sibling, stale.replace("stale info", "policy")], [sibling, stale.replace("!", "=")],
    [sibling.replace("atomic push failed", "stale info"), stale], [sibling, stale, "unexpected"]])
    expect(check(rows)).toBeFalse();
});
