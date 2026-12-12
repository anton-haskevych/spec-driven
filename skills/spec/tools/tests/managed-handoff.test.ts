import { expect, test } from "bun:test";
import { join } from "node:path";
import { managedHandoff, type HandoffDeps, type HandoffRequest } from "../commands/managed-handoff";
import { gitAt } from "../core/git";
import { cleanHandoff } from "../publish/managed-handoff";
import { claimDeps, target } from "./claims-managed-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree } from "./tree";

const branch = "feat/alpha";
const head = "a".repeat(40);
const input: HandoffRequest = {
  ...target, expected: { local: claimDocument({ branch }) }, head, defaultBranch: "main",
  plan: { kind: "files" }, docs: "branch", note: "next",
};

test("a refused writer cannot observe the plan, send, release or end a session", async () => {
  const tree = createTree("managed-handoff-");
  try {
    const runner = gitStub({ commonDir: join(tree.root, ".git") });
    const refusal = { ok: false, reason: "writer unavailable" } as const;
    const deps: HandoffDeps = {
      ...claimDeps(tree.root, runner),
      verifyWriter: () => refusal,
      async read() { throw Error("unexpected discovery"); },
      async endSession() { throw Error("unexpected session end"); },
    };
    expect(await managedHandoff(tree.root, input, deps)).toEqual(refusal);
    expect(runner.calls.every((args) => args[1] === "rev-parse")).toBeTrue();
  } finally {
    tree.cleanup();
  }
});

test("only the exact claimed branch and verified clean commit pass the local handoff checks", () => {
  const check = (index: string, ref = branch, commit = head, edits = "") => {
    const runner = gitStub({ commonDir: "/repo/.git", head: commit, answers: [
      [["git", "symbolic-ref", "-q", "HEAD"], { stdout: "refs/heads/" + ref }],
      [["git", "--no-optional-locks", "ls-files", "--cached", "-v", "-z"], { stdout: index }],
      [["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"], { stdout: edits }],
    ] });
    return cleanHandoff(gitAt("/repo", runner), input).ok;
  };
  expect(check("H note\0")).toBeTrue();
  expect(check("S note\0")).toBeFalse();
  expect(check("h note\0")).toBeFalse();
  expect(check("H note\0", "feat/beta")).toBeFalse();
  expect(check("H note\0", branch, "b".repeat(40))).toBeFalse();
  expect(check("H note\0", branch, head, " M note\0")).toBeFalse();
});
