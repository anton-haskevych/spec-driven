import { afterEach, beforeEach, expect, test } from "bun:test";
import { acceptReview } from "../runtime/codex/review-accept";
import { reviewCheckout } from "../runtime/codex/review-commit";
import { assessment, message, panelFixture } from "./codex-reviewer-receipts-fixture";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const reviewedAt = "b".repeat(40);
const blob = "c".repeat(40);
async function fixture(full = true) {
  const f = await panelFixture(tree, full);
  const pickup = structuredClone(f.panel.pickup);
  const change = `:000000 100644 ${"0".repeat(40)} ${blob} A\0docs/specs/checkout/${f.record.path}\0`;
  const head = { stdout: reviewedAt };
  const status = { stdout: "" };
  const index = { stdout: "H docs/specs/checkout/CLAUDE.md\0" };
  const diff = { stdout: change };
  const record = { stdout: f.record.text };
  const runner = strictRunner([
    [["git", "rev-parse", "--verify", "HEAD"], head],
    [["git", "--no-optional-locks", "status", "--porcelain", "--untracked-files=all"], status],
    [["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "--cached", "-v", "-z"], index],
    [["git", "rev-list", "--parents", "-1", reviewedAt], { stdout: reviewedAt + " " + pickup.head }],
    [["git", "diff", "--no-renames", "--raw", "--no-abbrev", "-z", pickup.head, reviewedAt, "--"], diff],
    [["git", "cat-file", "blob", blob], record],
  ]);
  const accept = () => acceptReview(runner, reviewedAt, pickup, f.panel, f.reads);
  return { ...f, pickup, runner, head, index, status, diff, record, accept };
}

test("a valid scoped commit cannot manufacture five reports or user approval", async () => {
  const f = await fixture();
  f.record.stdout = f.record.stdout.replace("- none", "- answered | Launch? | User approved.")
    .replace("Partial coverage.", "Complete and approved.");
  f.rows.delete("e");
  expect(reviewCheckout(f.pickup, f.runner, reviewedAt).ok).toBe(true);
  expect((await f.accept()).ok).toBe(false);
  expect(f.calls).toContain("thread/items/list e");
});

test("the committed report must match each native verdict", async () => {
  const f = await fixture();
  f.rows.get("b")![1]!.item = message(assessment("sound"));
  expect((await f.accept()).ok).toBe(false);
});

test("five independent responses prove participation only, even with an alleged answer", async () => {
  const f = await fixture();
  f.record.stdout = f.record.stdout.replace("- none", "- answered | Implement? | Yes.");
  expect(await f.accept()).toEqual({ ok: true, value: { kind: "reported", specialists: [
    { role: "principal-engineer", verdict: "sound" },
    { role: "integration-architect", verdict: "rethink" },
    { role: "adversarial-tester", verdict: "fix-then-proceed" },
    { role: "code-quality-reviewer", verdict: "sound" },
    { role: "prior-art-reviewer", verdict: "sound" },
  ] } });
});

test("verified gaps stay explicit regardless of what the prose claims", async () => {
  const f = await fixture(false);
  f.record.stdout = f.record.stdout.replace("Partial coverage.", "All specialists approved.");
  expect(await f.accept()).toEqual({ ok: true, value: { kind: "gaps", specialists: [
    { role: "principal-engineer", verdict: "sound" },
    { role: "integration-architect", gap: "failed" },
    { role: "adversarial-tester", gap: "empty" },
    { role: "code-quality-reviewer", gap: "timeout" },
    { role: "prior-art-reviewer", gap: "missing" },
  ] } });
});

test("no responding seats yields only gaps", async () => {
  const f = await fixture(false);
  f.rows.get("a")!.pop();
  f.record.stdout = f.record.stdout.replace("[principal-engineer]", "[]").replace("| sound |", "| idle |");
  const coverage = await f.accept();
  if (!coverage.ok) throw Error(coverage.reason);
  expect(coverage.value.kind).toBe("gaps");
  expect(coverage.value.specialists.every((outcome) => "gap" in outcome)).toBe(true);
});

test.each(["panel", "head", "extra", "multiple", "hidden"])("invalid %s stops before reading transcripts", async (change) => {
  const f = await fixture();
  if (change === "panel") f.panel.pickup.idleChildren = [];
  if (change === "head") f.head.stdout = f.pickup.head;
  if (change === "extra") f.diff.stdout += f.diff.stdout.replace("docs/specs/checkout/", "other/");
  if (change === "multiple") f.diff.stdout += f.diff.stdout;
  if (change === "hidden") f.index.stdout = "S hidden\0";
  expect((await f.accept()).ok).toBe(false);
  expect(f.calls).toEqual([]);
});

test.each(["record", "head", "status", "index", "pickup"])("a changed %s during reads invalidates coverage", async (change) => {
  const f = await fixture();
  const request = f.reads.request;
  f.reads.request = async (method, params) => {
    if (params.threadId === "e") {
      if (change === "record") f.record.stdout += "\nNew finding.";
      if (change === "head") f.head.stdout = f.pickup.head;
      if (change === "status") f.status.stdout = "?? unexpected";
      if (change === "index") f.index.stdout = "h hidden\0";
      if (change === "pickup") f.pickup.revision = "other";
    }
    return request(method, params);
  };
  expect((await f.accept()).ok).toBe(false);
  expect(f.calls).toContain("thread/items/list e");
});
