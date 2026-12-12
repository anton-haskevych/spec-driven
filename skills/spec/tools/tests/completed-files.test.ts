import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { completedFiles } from "../runtime/codex/completed-files";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

type Publication = Parameters<typeof completedFiles>[3];
let tree: Tree;
beforeEach(() => { tree = createTree("file-handoff-"); });
afterEach(() => tree.cleanup());

const start = "a".repeat(40);
const head = "b".repeat(40);
const approvedMain = "c".repeat(40);
const main = "d".repeat(40);
const snapshot = "e".repeat(40);
const phase = "phases/phase-1.md";
const path = "docs/specs/alpha/in-flight/phase-1.md";
const overview = "- [ ] Phase 1 — Work (phases/phase-1.md)\n";
const body = "# Phase 1\n";
const note = "Pick up the remaining checks.\n";

function fixture(change = "") {
  const cwd = realpathSync(tree.root);
  tree.spec("alpha", { [phase]: body, "progress.md": overview, "in-flight/phase-1.md": note });
  const git = ["git", "--no-replace-objects"];
  const literal = [...git, "--literal-pathspecs"];
  const blob = { stdout: "100644 blob " + "f".repeat(40) };
  const diff = [...git, "diff", "--no-renames", "--name-only", "-z"];
  const only = { stdout: path + "\0" };
  const extra = { stdout: path + "\0src/main.ts\0" };
  const runner = strictRunner([
    [[...literal, "ls-tree", head, "--", path], blob],
    [[...git, "cat-file", "blob", head + ":" + path], { stdout: change === "note" ? "Other" : note }],
    [[...literal, "ls-tree", start, "--", "docs/specs/alpha/" + phase], blob],
    [[...git, "show", start + ":docs/specs/alpha/" + phase], { stdout: body }],
    [[...literal, "ls-tree", start, "--", "docs/specs/alpha/progress.md"], blob],
    [[...git, "show", start + ":docs/specs/alpha/progress.md"], { stdout: overview }],
    [[...git, "rev-list", "--reverse", "--max-count=101", start + ".." + head, "--"], { stdout: head }],
    [[...git, "cat-file", "commit", head], { stdout: "parent " + start + "\n\nNote" }],
    [[...diff, start, head, "--"], change === "mixed" ? extra : only],
    [[...literal, "ls-tree", start, "--", path], blob],
    [[...git, "cat-file", "blob", start + ":" + path], { stdout: change === "prior" ? "Other" : "Original" }],
    [[...literal, "diff", "--quiet", head, main, "--", path], { code: change === "unpublished" ? 1 : 0 }],
    [[...git, "show", "-s", "--format=%P", main], { stdout: (change === "parent" ? start : approvedMain) + " " + snapshot }],
    [[...git, "show", "-s", "--format=%P", snapshot], { stdout: approvedMain }],
    [[...git, "merge-base", "--is-ancestor", approvedMain, approvedMain], {}],
    [[...diff, approvedMain, snapshot, "--"], change === "snapshot" ? extra : only],
    [[...diff, approvedMain, main, "--"], change === "merge" ? extra : only],
  ]);
  const registration = { kind: "registered", sha: head } as const;
  const publication: Publication = {
    head, approvedMain, main, note, target: { spec: "alpha", phase: "1", branch: "feat/alpha", defaultBranch: "main", head: start, docs: "main" },
    entry: {
      current: () => true,
      receipt: { schema: 1, nonce: "nonce", claim: "claim", pickup: "pickup", binding: "binding", registration },
      proof: { current: () => true, matchesClaim: () => true, registration,
        matchesPickup: (pointer, text, before) => pointer === phase && body === text && before === "Original" },
    },
  };
  const history = { entry: join(cwd, "entry"), ticks: change === "ticks", claude: change === "claude" };
  const verify = () => completedFiles(gitAt(cwd, runner), cwd, history, publication);
  return { verify, publication, cwd };
}

test("a Claude file handoff requires a work commit before the note", () => {
  expect(fixture("claude").verify()).toBeFalse();
});

test("a file publication needs the exact snapshot and the correct default tip for the docs policy", () => {
  const { verify, publication } = fixture();
  expect(verify()).toBeTrue();
  publication.target.docs = "branch";
  expect(verify()).toBeFalse();
  publication.main = approvedMain;
  expect(verify()).toBeTrue();
});

test.each(["note", "mixed", "prior", "unpublished", "parent", "snapshot", "merge", "ticks"])(
  "unproven %s preserves file handoff evidence", change => {
    expect(fixture(change).verify()).toBeFalse();
  });

test("a linked handoff note cannot authorize retirement, even with the same text", () => {
  const { verify, cwd } = fixture();
  unlinkSync(join(cwd, path));
  symlinkSync(tree.write("other", note), join(cwd, path));
  expect(verify()).toBeFalse();
});
