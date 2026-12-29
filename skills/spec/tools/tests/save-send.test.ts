import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { Save } from "../publish/save-attempt";
import { stubRunner } from "./stub-runner";
import { reconcile } from "../publish/save-send";
import { reply } from "../core/remote-push";

const ref = "refs/heads/main";
test("only an explicit stale destination permits rebuilding a proposal", () => {
  const rejected = (reason: string, target = ref) =>
    reply({ code: 1, stdout: "!\tlocal:" + target + "\t" + reason + "\n", stderr: "" }, ref).kind;
  expect(rejected("[rejected] (stale info)")).toBe("conflict");
  expect(rejected("[remote rejected] (incorrect old value provided)")).toBe("conflict");
  expect(rejected("[remote rejected] (failed to update ref)")).toBe("conflict");
  expect(rejected("[rejected] (protected branch)")).toBe("denied");
  expect(reply({ code: 0, stdout: "!\tlocal:" + ref + "\t[remote rejected] (policy)\n", stderr: "" }, ref).kind).toBe("denied");
  expect(rejected("[rejected] (fetch first)", "refs/heads/peer")).toBe("unknown");
  expect(rejected("[remote rejected] (protected branch)")).toBe("denied");
  expect(rejected("[remote failure] (remote failed to report status)")).toBe("unknown");
  expect(reply({ code: 1, stdout: "", stderr: "error: failed to push some refs to origin" }, ref).kind).toBe("denied");
  expect(reply({ code: 1, stdout: "", stderr: "fatal: disconnected\nerror: failed to push some refs" }, ref).kind).toBe("unknown");
});

test.each(["unchanged", "unreadable", "deleted", "rewritten"])("resolve a pending write with %s history", history => {
  const expected = "a".repeat(40);
  const tip = history === "deleted" ? "" : history === "rewritten" ? "c".repeat(40) : expected;
  const code = history === "unreadable" ? 128 : 1;
  const commit = "b".repeat(40);
  const runner = stubRunner([
    [["git", "check-ref-format"], {}],
    [["git", "symbolic-ref"], { code: 1 }],
    [["git", "rev-parse"], { stdout: tip }],
    [["git", "ls-remote"], { stdout: tip && tip + "\t" + ref }],
    [["git", "fetch"], {}],
    [["git", "update-ref"], {}],
    [["git", "--no-replace-objects", "merge-base"], { code }],
  ]);
  const pending = { branch: "main", expected, commit, step: "branch" as const, paths: ["docs/specs/a/design.md"] };
  let saved = 0;
  const save: Save = {
    git: gitAt("/project", runner),
    scope: { top: "/project", common: "/project/.git", main: "main", branch: "main", spec: "a",
      command: "publish-docs", origin: "origin", key: "owner" },
    state: { source: commit, pending, warnings: [] },
    gate: () => undefined, isForeign: false, restart() {}, check() {}, record() { saved++; }, finish() { throw Error("unexpected completion"); }, close() {},
  };
  if (history === "unchanged") expect(reconcile(save)).toBe("never arrived");
  else expect(() => reconcile(save)).toThrow("unconfirmed");
  expect([save.state.pending, saved]).toEqual(history === "unchanged" ? [undefined, 1] : [pending, 0]);
  if (tip) expect(runner.calls.some(call => call.includes("merge-base"))).toBeTrue();
  expect(runner.calls.some(call => call.includes("push"))).toBeFalse();
});
