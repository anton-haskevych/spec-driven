import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { Save } from "../publish/save-attempt";
import { stubRunner } from "./stub-runner";
import { reconcile, reply } from "../publish/save-send";

const ref = "refs/heads/main";
test("only an explicit stale destination permits rebuilding a proposal", () => {
  const rejected = (reason: string, target = ref) =>
    reply({ code: 1, stdout: "!\tlocal:" + target + "\t" + reason + "\n", stderr: "" }, ref);
  expect(rejected("[rejected] (stale info)")).toBe("race");
  expect(rejected("[rejected] (fetch first)", "refs/heads/peer")).toBe("unknown");
  expect(rejected("[remote rejected] (protected branch)")).toBe("rejected");
  expect(reply({ code: 1, stdout: "", stderr: "error: failed to push some refs to origin" }, ref)).toBe("rejected");
  expect(reply({ code: 1, stdout: "", stderr: "fatal: disconnected\nerror: failed to push some refs" }, ref)).toBe("unknown");
});

test.each([1, 128])("missing ancestry proof retains the original proposal, status %s", code => {
  const expected = "a".repeat(40);
  const commit = "b".repeat(40);
  const runner = stubRunner([
    [["git", "check-ref-format"], {}],
    [["git", "symbolic-ref"], { code: 1 }],
    [["git", "rev-parse"], { stdout: expected }],
    [["git", "ls-remote"], { stdout: expected + "\t" + ref }],
    [["git", "fetch"], {}],
    [["git", "update-ref"], {}],
    [["git", "--no-replace-objects", "merge-base"], { code }],
  ]);
  const pending = { branch: "main", expected, commit, step: "branch" as const, paths: ["docs/specs/a/design.md"] };
  const save: Save = {
    git: gitAt("/project", runner),
    scope: { top: "/project", common: "/project/.git", main: "main", branch: "main", spec: "a",
      command: "publish-docs", origin: "origin", key: "owner" },
    state: { source: commit, pending, warnings: [] },
    gate: () => undefined, check() {}, record() { throw Error("unexpected write"); }, finish() { throw Error("unexpected completion"); }, close() {},
  };
  expect(() => reconcile(save)).toThrow("unconfirmed");
  expect(save.state.pending).toEqual(pending);
  expect(runner.calls.some(call => call.includes("merge-base"))).toBeTrue();
  expect(runner.calls.some(call => call.includes("push"))).toBeFalse();
});
