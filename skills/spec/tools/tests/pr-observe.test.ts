import { expect, test } from "bun:test";
import type { AsyncRunner, RunOptions, RunResult } from "../core/run";
import { toPrRows } from "../pr/checks/rollup";
import { observePrs } from "../pr/observe";
import { ghPrsAnswer } from "./pr-factories";

const merged = { number: 7, state: "MERGED", isDraft: false, url: "u", headRefName: "crew/checkout-0123456789ab", headRefOid: "aaa", baseRefName: "main", isCrossRepository: false,
  mergedAt: "2026-12-22T10:00:00Z", closedAt: "2026-12-22T10:00:00Z", mergeCommit: { oid: "fff" }, reviewDecision: "APPROVED",
  labels: [{ name: "hold-for-review" }], latestReviews: [{ id: "PRR_1", state: "APPROVED", submittedAt: "2026-12-22T09:00:00Z" }] };

function answering(result: Partial<RunResult>) {
  const calls: { argv: readonly string[]; options?: RunOptions }[] = [];
  const runner: AsyncRunner = { async run(argv, options) {
    calls.push({ argv, options });
    return { code: 0, stdout: "", stderr: "", ...result };
  } };
  return { calls, runner };
}

test("several PRs take one limited request, and a number GitHub doesn't know leaves the others readable", async () => {
  const { calls, runner } = answering(ghPrsAnswer({ 7: merged, 9: null }));
  const seen = await observePrs(runner, "/repo", [7, 9, 7]);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.options).toMatchObject({ cwd: "/repo", timeoutMs: expect.any(Number) });
  // The held-PR wait compares a reading with a row of the board's list, so both must say the same.
  const [listed] = toPrRows([], [merged], []);
  expect(seen.get(7)).toMatchObject({ kind: "read", pr: { ...listed!, repository: "acme/app" } });
  expect(seen.get(9)).toEqual({ kind: "missing" });
});

test.each<[string, Partial<RunResult>, string]>([
  ["a timeout", { code: 124, stderr: "timed out after 10000 ms" }, "timed out after 10000 ms"],
  ["a repository this login can't see", { code: 1, stdout: JSON.stringify({ data: { repository: null }, errors: [{ type: "NOT_FOUND", path: ["repository"] }] }), stderr: "gh: Could not resolve to a Repository" }, "gh: Could not resolve to a Repository"],
  ["an answer without the PR's branch", ghPrsAnswer({ 7: { ...merged, headRefName: null } }), "GitHub's answer for #7 is incomplete"],
])("%s is unknown, never missing", async (_, result, reason) => {
  expect((await observePrs(answering(result).runner, "/repo", [7])).get(7)).toEqual({ kind: "unknown", reason });
});

test("no number asks nothing", async () => {
  const { calls, runner } = answering({});
  expect((await observePrs(runner, "/repo", [])).size).toBe(0);
  expect(calls).toEqual([]);
});
