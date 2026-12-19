import { afterEach, describe, expect, test } from "bun:test";
import { basename } from "node:path";
import type { Runner } from "../core/run";
import { withLocalWork } from "../board/local-work";
import { CLAUDE_CODE_SOURCE, type SessionDoc } from "../sessions/session-doc";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { sessionDoc } from "./record-factories";

let repo: TestRepo | undefined;
afterEach(() => repo?.cleanup());

const doc = (tree: string, overrides: Partial<SessionDoc> = {}): SessionDoc =>
  sessionDoc({ ref: { source: CLAUDE_CODE_SOURCE, id: `s-${tree}` }, host: "laptop", tree, ahead: 3, edited: 5, ...overrides });

describe("withLocalWork", () => {
  test("a tree on this machine is counted as it is now, not as the session last saw it", () => {
    repo = repoWithOrigin("local-work-");
    repo.write("a.txt", "a");
    const tree = repo.dir;
    const docs = [doc(basename(tree)), doc(basename(tree), { ahead: 4 })];
    let statuses = 0;
    const runner: Runner = { run(argv, options) {
      if (argv.includes("status")) statuses++;
      return isolatedRunner.run(argv, options);
    } };
    const refresh = () => withLocalWork(docs, "laptop", [tree], runner);
    expect(refresh()).toMatchObject([{ ahead: 0, edited: 1 }, { ahead: 0, edited: 1 }]);
    expect(statuses).toBe(1);
    repo.write("b.txt", "b");
    expect(refresh()).toMatchObject([{ edited: 2 }, { edited: 2 }]);
    expect(statuses).toBe(2);
  });

  test("another machine's document, a tree that is gone and a document with nothing to check stay as written", () => {
    repo = repoWithOrigin("local-work-");
    const other = doc("their-tree", { host: "desktop" });
    const gone = doc("gone");
    const clean = doc(basename(repo.dir), { ahead: 0, edited: 0 });
    expect(withLocalWork([other, gone, clean], "laptop", [repo.dir], isolatedRunner)).toEqual([other, gone, clean]);
  });

  test("a repo with no remote drops ahead", () => {
    repo = repoWithOrigin("local-work-");
    repo.git("remote", "remove", "origin");
    const [refreshed] = withLocalWork([doc(basename(repo.dir))], "laptop", [repo.dir], isolatedRunner);
    expect(refreshed && "ahead" in refreshed).toBe(false);
  });
});

test("failed status and partial counts do not suppress a later successful observation", () => {
  let reads = 0;
  const runner: Runner = { run(argv) {
    if (argv.includes("status")) reads++;
    if (reads === 1 || (reads === 2 && argv.includes("rev-list"))) return { code: 1, stdout: "", stderr: "busy" };
    const stdout = argv.includes("status") ? "?? new.txt\0" : argv.includes("remote") ? "origin" : "1";
    return { code: 0, stdout, stderr: "" };
  } };
  const original = doc("work");
  const result = withLocalWork([original, original, original], "laptop", ["/repo/work"], runner);
  expect(result[0]).toEqual(original);
  expect(result[1]).not.toHaveProperty("ahead");
  expect(result[1]?.edited).toBe(1);
  expect(result[2]).toMatchObject({ ahead: 1, edited: 1 });
});
