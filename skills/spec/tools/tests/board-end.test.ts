import { observedEnd } from "../runtime/codex/board-outstanding";
import { fakeRecord } from "./fake-record";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { noOutstandingWrites } from "../runtime/codex/board-end";
import type { SessionRef } from "../runtime/sessions";
import { claimant, claimDocument, claudeSource } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function check(remote?: SessionRef | "offline" | "unreadable") {
  const tip = "a".repeat(40);
  const body = "tree " + tip + "\n\n" + JSON.stringify({
    ...claimDocument({ ref: typeof remote === "object" ? remote : claimant }).record,
    holder: { host: "machine", user: "Anton" },
  }) + "\n";
  const runner = stubRunner([
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: tree.root }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"],
      { code: remote === "offline" ? 1 : 0, stdout: remote ? tip + "\trefs/spec-claims/alpha/1\n" : "" }],
    [["git", "fetch", "-q", "--stdin"], { code: remote === "unreadable" ? 1 : 0 }],
    [["git", "--no-replace-objects", "cat-file", "--batch"],
      { stdout: tip + " commit " + Buffer.byteLength(body) + "\n" + body + "\n" }],
  ]);
  return noOutstandingWrites({ common: tree.root, git: gitAt(tree.root, runner), input: {
    cwd: tree.root, expectedOwn: claimant, revision: "sha256:" + tip + "b".repeat(24),
    executionPath: "/plugin/skills/spec/SKILL.md", async read() { throw Error("unexpected discovery"); },
  } });
}

test("a board-only end needs complete local and origin evidence for the exact source-qualified session", () => {
  const peer = { ...claimant, source: claudeSource };
  expect(check().ok).toBeTrue();
  expect(check("offline").ok).toBeFalse();
  expect(check("unreadable").ok).toBeFalse();
  expect(check(claimant).ok).toBeFalse();
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify(claimDocument({ ref: peer }).record));
  expect(check(peer).ok).toBeTrue();
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect(check(peer).ok).toBeFalse();
  tree.write("spec-board/claims/alpha#1.json", "broken");
  expect(check().ok).toBeFalse();
});

test("an in-progress flush and an unreadable outbox keep the stamp live", () => {
  tree.write("spec-board/outbox/flush.lock", "pending");
  expect(check().ok).toBeFalse();
});

test("broken claim and outbox links cannot imply an empty queue", () => {
  tree.write("spec-board/empty", "");
  symlinkSync("missing", join(tree.root, "spec-board/outbox"));
  expect(check().ok).toBeFalse();
});

test("an uncertain end needs the exact attempted deletion at the live tip", () => {
  const port = fakeRecord();
  const sha = port.landFromAnotherMachine([{ path: "other", text: "record" }]);
  const lost = observedEnd({ ...port, push: () => ({ kind: "offline", reason: "disconnected" }) });
  expect(lost.push(sha, { kind: "absent" }).kind).toBe("pushed");
  expect(lost.push("different", { kind: "absent" }).kind).toBe("offline");
});
