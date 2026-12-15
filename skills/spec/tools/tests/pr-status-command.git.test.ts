import { afterEach, describe, expect, test } from "bun:test";
import { prStatus } from "../commands/pr/status";
import { ghPrViewJson } from "./pr-factories";
import { routeGh, sequencedRunner } from "./stub-runner";
import { isolatedRunner, type TestRepo } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { prDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";

describe("pr status on a joined spec (real git)", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());
  const onRecord = (path: string) => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${path}`));

  test("a PR merged on github.com moves its document to merged", async () => {
    repo = joinedRepo("spec-pr-status-joined-");
    const merged = ghPrViewJson({ number: 40, state: "MERGED", headRefName: "feat/alpha", headRefOid: "abcdef0123", mergeCommit: "fedcba9876" });
    const stub = sequencedRunner([[["gh", "pr", "view", "40"], [{ stdout: merged }]]]);
    const lines = (await prStatus(repo.dir, ["40"], routeGh(stub, isolatedRunner), new Date("2026-11-12T10:00:00Z"), {})).split("\n");
    expect(lines[1]).toBe("verdict: merged");
    expect(onRecord(prDocPath("alpha", "default"))).toEqual({ group: "default", branch: "feat/alpha", state: "merged", number: 40, headRefOid: "abcdef0123", mergedSha: "fedcba9876" });
  }, 30_000);
});
