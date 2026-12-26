import { expect, test } from "bun:test";
import { releaseGitHub } from "../pr/release-github";

const sha = "1".repeat(40), head = "2".repeat(40);
const run = { id: 1, workflow_id: 8, name: "Release", head_sha: sha, head_branch: "main", run_started_at: "2026-12-01T00:01:00Z", status: "completed", conclusion: "success" };
const api = (response: unknown, code = 0) => releaseGitHub("repo", "github.com/owner/repo", "main", {
  async run() { return { code, stderr: "", stdout: JSON.stringify(response) }; },
});
const page = (...rows: unknown[]) => ({ total_count: rows.length, workflow_runs: rows });

test("only complete successful Actions responses can prove absence or success", async () => {
  expect(await api([page()]).runs(sha)).toEqual([]);
  expect(await api([page()], 1).runs(sha)).toBeUndefined();
  for (const response of [[], [{}], [{ ...page(run), total_count: 2 }], [page(run, run)]])
    expect(await api(response).runs(sha)).toBeUndefined();
  for (const patch of [{ workflow_id: null }, { id: 0 }, { head_sha: head }, { name: "" }, { status: null }, { conclusion: null }, { run_started_at: "2026-12-01" }])
    expect(await api([page({ ...run, ...patch })]).runs(sha)).toBeUndefined();
  const rows = Array.from({ length: 101 }, (_, id) => ({ ...run, id: id + 1 }));
  expect(await api([{ ...page(...rows.slice(0, 100)), total_count: 101 }, { ...page(rows[100]), total_count: 101 }]).runs(sha)).toHaveLength(101);
});

test("the clock starts only at this PR's verified merge onto the default branch", async () => {
  const merged_at = "2026-12-01T00:00:01Z";
  const pr = { number: 4, merged: true, merged_at, merge_commit_sha: sha, head: { sha: head }, base: { ref: "main" } };
  const merge = { number: 4, mergedSha: sha, head };
  expect(await api(pr).mergeDetails(merge)).toEqual({ time: merged_at });
  for (const patch of [{ number: 5 }, { merged_at: "2026-12-01" }, { merged_at: "2026-02-30T00:00:00Z" }, { merged: false },
    { merge_commit_sha: head }, { head: { sha } }, { base: { ref: "feature" } }])
    expect(await api({ ...pr, ...patch }).mergeDetails(merge)).toBeUndefined();
});

test("path policy needs every PR file including the old name of a rename", async () => {
  const time = "2026-12-01T00:00:01Z";
  const pr = { number: 4, merged: true, merged_at: time, merge_commit_sha: sha, head: { sha: head }, base: { ref: "main" }, changed_files: 2 };
  const merge = { number: 4, mergedSha: sha, head };
  const files = (pages: unknown[]) => releaseGitHub("repo", "github.com/owner/repo", "main", {
    async run(args) { return { code: 0, stderr: "", stdout: JSON.stringify(args.includes("--paginate") ? pages : pr) }; },
  }).mergeDetails(merge, true);
  const one = { filename: "app", status: "modified" }, two = { filename: "doc", status: "renamed" };
  expect(await files([[one]])).toBeUndefined();
  expect(await files([[one], [one]])).toBeUndefined();
  expect(await files([[one], [two]])).toBeUndefined();
  expect(await files([[one], [{ ...two, previous_filename: "infra/config" }]])).toEqual({ time, files: ["app", "doc", "infra/config"] });
});
