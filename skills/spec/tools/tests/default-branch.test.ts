import { expect, test } from "bun:test";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { bookkeeping } from "../hub/change";
import { openHub } from "../hub/open";
import { knownDefaultBranch } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { storeTips } from "../sync/tips";
import { valueOf } from "./hub-fixture";
import { stubRunner, type CannedRuns } from "./stub-runner";
import { createTree } from "./tree";

const TIP = "a".repeat(40), ORIGIN = "https://example.test/o/renamed.git";
const cloneAt = (root: string, more: CannedRuns, origin = ORIGIN) => stubRunner([
  [["git", "remote", "get-url", "origin"], { stdout: origin }],
  [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: join(root, ".git") }], ...more]);

test("a renamed default branch is known from the next round, also when it moved to no other commit", () => {
  const tree = createTree(), hub = valueOf(openHub());
  try {
    const runner = cloneAt(tree.root, [[["git", "symbolic-ref"], { stdout: "origin/old" }]]), known = () => knownDefaultBranch(gitAt(tree.root, runner));
    const project = valueOf(bookkeeping.rememberClone(hub, { commonDir: join(tree.root, ".git"), mainDir: tree.root, origin: ORIGIN }));
    const lease = valueOf(bookkeeping.takeLease(hub, "sync renamed", "test", 1, 1_000))!;
    const round = (name: string) => valueOf(storeTips(hub, project, { main: { name, tip: TIP, person: "anton", subject: "x" }, branches: [] }, 1, lease));
    expect(known()).toBe("old");
    round("master");
    expect(known()).toBe("master");
    round("main");
    expect(known()).toBe("main");
  } finally { hub.close(); tree.cleanup(); }
});

test("GitHub is asked for the name only when nobody here knows it", () => {
  const asking = (head: CannedRuns) => {
    const runner = cloneAt("/nowhere", [...head, [["gh", "api"], { stdout: "trunk\n" }]], "https://example.test/o/new.git");
    return { name: defaultBranch("/nowhere", runner), asked: runner.calls.some(([program]) => program === "gh") };
  };
  expect(asking([[["git", "symbolic-ref"], { stdout: "origin/main" }]])).toEqual({ name: "main", asked: false });
  expect(asking([])).toEqual({ name: "trunk", asked: true });
});
