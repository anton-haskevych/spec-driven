import { expect, test } from "bun:test";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { checkLane } from "../publish/managed-lane-checks";
import { GATES_FILE } from "../playbook/gates";
import { followsRejection, laneCandidate, laneTips, pushLaneTips } from "../publish/managed-lane-git";
import type { LaneRequest, LaneScope } from "../publish/managed-lane-scope";
import { RECORD_REF } from "../record/layout";
import { claimDocument } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";

const main = "a".repeat(40);
const spec = "b".repeat(40);
const head = "c".repeat(40);
const claim = "d".repeat(40);
const record = "e".repeat(40);

const scope: LaneScope = {
  spec: "alpha", branch: "feat/alpha-pr-a", specBranch: "feat/alpha", defaultBranch: "main",
  cutFrom: main, phases: ["1"], specDir: "docs/specs/alpha/", handoffFiles: [],
  readBoard: () => ({ ok: true, value: undefined }),
};
const request: LaneRequest = {
  spec: "alpha", phase: "1", group: "A", head, defaultBranch: "main", docs: "branch", recordHead: record,
  expected: { remote: { document: claimDocument(), sha: claim, holder: { host: "host", user: "user" } } },
};
const lines = [
  "ref: refs/heads/main\tHEAD", main + "\tHEAD", main + "\trefs/heads/main", spec + "\trefs/heads/feat/alpha",
  claim + "\t" + claimRef("alpha", "1"), record + "\t" + RECORD_REF,
];
const refs = (stdout: string) => laneTips(gitAt("/repo", stubRunner([[["git", "ls-remote", "--symref"], { stdout }]])), scope, request);

test("an absent lane is create-only when every other ref is exact and unambiguous", () => {
  const response = lines.join("\n");
  expect(refs(response)).toEqual({ ok: true, value: { main, spec, lane: null } });
  for (const line of lines) expect(refs(lines.filter((l) => l !== line).join("\n")).ok).toBeFalse();
  expect(refs(response.replace(claim, head)).ok).toBeFalse();
  expect(refs(response.replace(record, head)).ok).toBeFalse();
  expect(refs(response + "\n" + lines[3]).ok).toBeFalse();
  expect(refs(response + "\n" + head + "\trefs/tags/feat/alpha-pr-a").ok).toBeFalse();
});

test.each(["main", "spec", "lane"] as const)("a non-fast-forward %s blocks the entire atomic push", (name) => {
  const from = { main, spec, lane: "f".repeat(40) };
  const runner = stubRunner([
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", from[name]], { code: 1 }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor"], {}],
  ]);
  const result = pushLaneTips(gitAt("/repo", runner), scope, from, { main: head, spec: head, lane: head });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("non-fast-forward") });
  expect(runner.calls.some((argv) => argv[1] === "push")).toBeFalse();
});

test("the first generated merge must have the authorized author even if a later merge would match", () => {
  const generated = "1".repeat(40);
  const runner = stubRunner([
    [["git", "--no-replace-objects", "merge-base"], { code: 1 }],
    [["git", "merge-tree"], { stdout: main + "\0" }],
    [["git", "--no-replace-objects", "commit-tree"], { stdout: generated }],
    [["git", "--no-replace-objects", "show", "-s", "--format=%an", generated], { stdout: "different" }],
    [["git", "--no-replace-objects", "show"], { stdout: "spec-tests" }],
  ]);
  expect(laneCandidate(gitAt("/repo", runner), head, { spec, main, lane: null }, "spec-tests"))
    .toMatchObject({ ok: false, reason: "unexpected merge author" });
  expect(runner.calls.filter(args => args.includes("commit-tree"))).toHaveLength(1);
});

test("a fast-forward keeps the incoming author without creating a merge", () => {
  const runner = stubRunner([
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", spec, head], { code: 1 }],
    [["git", "--no-replace-objects", "merge-base"], {}],
  ]);
  expect(laneCandidate(gitAt("/repo", runner), head, { spec, main, lane: null }, "spec-tests"))
    .toEqual({ ok: true, value: spec });
  expect(runner.calls.every(args => args.includes("merge-base"))).toBeTrue();
});

test("an edited playbook cannot reuse the approved gate name", () => {
  const runner = stubRunner([
    [["git", "show", main + ":" + GATES_FILE], { stdout: "## unit\n- [ ] Check patch" }],
    [["git", "rev-parse"], { stdout: head }],
    [["git", "diff", "--quiet", main, head, "--", GATES_FILE], { code: 1 }],
  ]);
  const prepared = { request, tips: { spec, main, lane: null }, gates: ["unit"] };
  expect(checkLane(gitAt("/repo", runner), prepared, "/repo", {
    commands: new Map([["Check patch", ["git", "diff", "--check"]]]), runner,
  })).toBeUndefined();
  expect(runner.calls.at(-1)).toEqual(["git", "diff", "--quiet", main, head, "--", GATES_FILE]);
});

test("retry requires forward movement and proof the rejected candidate did not land", () => {
  const prior = { branch: scope.branch, specBranch: scope.specBranch, candidate: head, head: main,
    tips: { lane: null, main, spec }, changes: [], gates: ["unit"], tree: claim };
  const next = { ...prior, head, tips: { ...prior.tips, spec: record } };
  const moved = (code: number) => gitAt("/repo", stubRunner([
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", spec, record], {}],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", head, record], { code }],
  ]));
  expect(followsRejection(moved(1), prior, next)).toBeTrue();
  for (const code of [0, 128]) expect(followsRejection(moved(code), prior, next)).toBeFalse();
  for (const tips of [prior.tips, { ...next.tips, main: spec }, { ...next.tips, lane: head }])
    expect(followsRejection(moved(1), prior, { ...next, tips })).toBeFalse();
});
