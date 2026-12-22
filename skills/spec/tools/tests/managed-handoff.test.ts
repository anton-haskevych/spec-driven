import { expect, test } from "bun:test";
import { join } from "node:path";
import { managedHandoff, type HandoffDeps, type HandoffRequest } from "../commands/managed-handoff";
import { gitAt } from "../core/git";
import { cleanHandoff, sendPublication } from "../publish/managed-handoff";
import { claimDeps, target } from "./claims-managed-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { gitStub, stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const branch = "feat/alpha";
const head = "a".repeat(40);
const input: HandoffRequest = {
  ...target, expected: { local: claimDocument({ branch }) }, head, defaultBranch: "main",
  plan: { kind: "files" }, docs: "branch", note: "next",
};

test("an atomic file publication needs an exact remote rejection for every proposed ref", () => {
  const main = "b".repeat(40);
  const publish = "c".repeat(40);
  const expected = { branch: "d".repeat(40), main, board: null };
  const feature = "!\t" + head + ":refs/heads/" + branch + "\t[remote rejected] (pre-receive hook declined)";
  const docs = "!\t" + publish + ":refs/heads/main\t[remote rejected] (pre-receive hook declined)";
  const send = (rows: string[], code = 1, branchOnly = false, plan = input.plan, board: string | null = null) => {
    const git = gitAt("/repo", stubRunner([
      [["git", "check-ref-format"], {}],
      [["git", "--no-replace-objects", "merge-base", "--is-ancestor"], {}],
      [["git", "push", "--porcelain", "--atomic"], { code, stdout: rows.join("\n") }],
    ]));
    return sendPublication(git, { branch, defaultBranch: "main" }, head, branchOnly ? { main } : { main, publish },
      { ...expected, board }, plan);
  };
  const recordHead = "e".repeat(40);
  const joined = { kind: "joined", recordHead } as const;
  expect(send([feature], 1, true, joined, recordHead).declined).toBeTrue();
  expect(send([feature], 1, true, joined, main).declined).toBeUndefined();
  expect(send([feature, docs], 1, false, joined, recordHead).declined).toBeUndefined();
  expect(send([], 1, true, joined, recordHead).unacknowledged).toBeTrue();
  expect(send([feature], 1, true).declined).toBeTrue();
  for (const rows of [[], [docs], [feature, docs], [feature, feature], [feature.replace(head, publish)],
    [feature.replace("!", " ")], [feature.replace("[remote rejected]", "[rejected]")],
    [feature.replace("pre-receive hook declined", "incorrect old value provided")]]) {
    expect(send(rows, 1, true).declined).toBeUndefined();
    expect(send(rows, 1, true, joined, recordHead).declined).toBeUndefined();
  }
  expect(send([feature, docs]).declined).toBeTrue();
  expect(send([docs, feature], 0).declined).toBeUndefined();
  expect(send([]).unacknowledged).toBeTrue();
  for (const rows of [[], [feature], [docs], [feature, feature], [feature, docs, feature], [feature, docs.replace(publish, main)],
    [feature.replace("!", " "), docs], [feature.replace("[remote rejected]", "[rejected]"), docs],
    [feature, docs.replace("pre-receive hook declined", "failed to update ref")]]) {
    expect(send(rows).declined).toBeUndefined();
  }
});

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
      [["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "--cached", "-v", "-z"], { stdout: index }],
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
