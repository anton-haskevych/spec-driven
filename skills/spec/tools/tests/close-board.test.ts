import { afterEach, beforeEach, expect, test } from "bun:test";
import { pendingBoardChange } from "../close/board";
import { gitAt } from "../core/git";
import { cardDocPath } from "../cards/paths";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { viewOf } from "./fake-record";
import { cardDoc } from "./record-factories";
import { gitStub, stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const now = new Date("2026-12-11T20:00:00Z");
let tree: Tree;
beforeEach(() => { tree = createTree("close-board-"); });
afterEach(() => tree.cleanup());

function queued(command: string, args: unknown) {
  return queueIntent(outboxDir(tree.root), { session: "earlier", command, args }, now);
}

function pending(spec: string) {
  const git = gitAt(tree.root, gitStub({ commonDir: tree.root }));
  const view = viewOf({
    [cardDocPath("c1")]: cardDoc({ id: "c1", coveredBy: ["alpha#2"] }),
    [cardDocPath("c2")]: cardDoc({ id: "c2", coveredBy: ["other"] }),
  });
  return pendingBoardChange(git, spec, view);
}

test("only changes to this spec block close, including a blocked tick from an earlier session", () => {
  queued("field", { spec: "other", key: "status", value: "active" });
  queued("card", { action: "update", id: "c2", fields: { note: "unrelated" } });
  expect(pending("alpha")).toEqual({ ok: true, value: undefined });
  const n = queued("tick", { spec: "alpha", session: "different", phase: "2", task: "2.3" });
  const before = listOutbox(outboxDir(tree.root));
  expect(pending("alpha")).toEqual({ ok: true, value: { n, state: "blocked" } });
  expect(listOutbox(outboxDir(tree.root))).toEqual(before);
});

test("a card change covers a phase by its stored link or by a queued change to that link", () => {
  queued("card", { action: "update", id: "c1", fields: { note: "alpha" } });
  queued("card", { action: "cover", id: "c2", add: ["beta#3"], remove: ["gamma"] });
  expect(pending("alpha")).toEqual({ ok: true, value: { n: 1, state: "queued" } });
  for (const spec of ["beta", "gamma"]) expect(pending(spec)).toEqual({ ok: true, value: { n: 2, state: "queued" } });
  expect(pending("bet")).toEqual({ ok: true, value: undefined });
});

test("an inaccessible outbox is not evidence of an empty one", () => {
  expect(pendingBoardChange(gitAt(tree.root, stubRunner([])), "alpha").ok).toBe(false);
  tree.write("spec-board/outbox", "not a directory");
  expect(pending("alpha").ok).toBe(false);
});

test.each([
  ["truncated JSON", '{"n":1,'],
  ["unknown actor", JSON.stringify({ n: 1, command: "tick", actor: { version: 100 }, args: { spec: "alpha" }, queuedAt: now.toISOString() })],
  ["missing target", JSON.stringify({ n: 1, command: "future", args: {}, queuedAt: now.toISOString() })],
])("the outbox cannot rule out work for the closing spec with %s", (_, text) => {
  tree.write("spec-board/outbox/1.json", text);
  const before = listOutbox(outboxDir(tree.root));
  expect(pending("alpha")).toEqual({ ok: false, reason: "can't identify the spec for board change #1" });
  expect(listOutbox(outboxDir(tree.root))).toEqual(before);
});

test("a queued card edit needs a readable covering card to rule out changes to this spec", () => {
  queued("card", { action: "update", id: "c3", fields: { note: "check coverage" } });
  expect(pending("alpha").ok).toBe(false);
  expect(pendingBoardChange(gitAt(tree.root, gitStub({ commonDir: tree.root })), "alpha").ok).toBe(false);
});
