import { describe, expect, test } from "bun:test";
import type { Result } from "../core/result";
import type { CommitRun, PrView } from "../pr/checks/types";
import { withUnlistedRuns } from "../pr/checks/unlisted-runs";
import { check, prView, rules } from "./pr-factories";

const HEAD = "1a2b3c4d5e6f";
const run = (id: number, status: string): CommitRun => ({ id, status, conclusion: status === "completed" ? "success" : "" });
const names = (view: PrView) => view.checks.map((row) => `${row.name}: ${row.bucket}`);

function complete(view: Partial<PrView>, runs: Result<CommitRun[]>, required: string[] = []) {
  const asked: string[] = [];
  const read = (sha: string) => {
    asked.push(sha);
    return runs;
  };
  return { view: withUnlistedRuns(prView({ headRefOid: HEAD, ...view }), rules({ external: ["Vercel*"], required }), read), asked };
}

describe("withUnlistedRuns", () => {
  test("a run still going with nothing unfinished listed counts as queued", () => {
    const { view, asked } = complete({ checks: [check({ name: "E2E Tests", runId: 1 })] }, { ok: true, value: [run(1, "completed"), run(2, "queued"), run(3, "in_progress")] });
    expect(names(view)).toEqual(["E2E Tests: pass", "run 2 (its checks are not listed yet): queued", "run 3 (its checks are not listed yet): queued"]);
    expect(asked).toEqual([HEAD]);
  });

  test("a run between two of its jobs counts as queued too: the next job is not listed before it can start", () => {
    const { view } = complete({ checks: [check({ name: "Detect Changes", runId: 2 })] }, { ok: true, value: [run(2, "in_progress")] });
    expect(names(view)).toEqual(["Detect Changes: pass", "run 2 (its checks are not listed yet): queued"]);
  });

  test("finished runs and a run held only by an external check leave the list as it is", () => {
    const checks = [check({ runId: 1 }), check({ name: "Vercel – site", bucket: "running", runId: 2 })];
    expect(complete({ checks }, { ok: true, value: [run(1, "completed"), run(2, "in_progress")] }).view.checks).toEqual(checks);
  });

  test("runs that can't be read are not green", () => {
    const { view } = complete({ checks: [check()] }, { ok: false, reason: "timed out after 10000 ms" });
    expect(names(view)).toEqual(["Backend Tests: pass", "runs of 1a2b3c4 (gh: timed out after 10000 ms): queued"]);
  });

  test("a required check the list lacks waits for the run that may still bring it", () => {
    const { view } = complete({ checks: [check({ name: "Docs", runId: 1 })] }, { ok: true, value: [run(1, "completed"), run(2, "queued")] }, ["Detect Changes"]);
    expect(names(view)).toEqual(["Docs: pass", "run 2 (its checks are not listed yet): queued"]);
  });

  test("a list that is not green for any other reason doesn't ask GitHub", () => {
    const runs: Result<CommitRun[]> = { ok: true, value: [run(2, "queued")] };
    for (const view of [{ checks: [check({ bucket: "fail" })] }, { checks: [check({ bucket: "running" })] }, { checks: [] }, { state: "MERGED", checks: [check()] }])
      expect(complete(view, runs).asked).toEqual([]);
  });
});
