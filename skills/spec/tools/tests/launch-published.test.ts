import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { launchLayout } from "../launch/published";
import { FILES_ONLY, planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { createTree, JOINED_STUB, type Tree } from "./tree";

let tree: Tree;
let root: string;
const line = "- [ ] Phase 1 — First → `phases/phase-1.md`\n";
const entry = "---\npr: A\n---\n- [ ] work\n";

beforeEach(() => {
  tree = createTree();
  root = realpathSync(tree.root);
});
afterEach(() => tree.cleanup());

test("joined group and base come from the record when the phase file is frozen", () => {
  tree.spec("alpha", { "progress.md": JOINED_STUB, "phases/phase-1.md": entry });
  const docs = joinedDocs("alpha", [phaseDoc({ pr: "B" })], { specBranch: { cutFrom: "main", shipAlone: [] } });
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
  const layout = launchLayout(root, plans, "alpha", "1");
  if (!layout.ok) throw Error(layout.reason);
  expect(layout.value.layout.groups.get("B")).toMatchObject({
    branch: "feat/alpha-pr-b", base: { kind: "spec-branch", branch: "feat/alpha" },
  });
  expect(launchLayout(root, FILES_ONLY, "alpha", "1").ok).toBeFalse();
});

test("a missing or invalid file cannot silently select the default branch", () => {
  tree.spec("alpha", { "progress.md": line });
  expect(launchLayout(root, FILES_ONLY, "alpha", "1").ok).toBeFalse();
  for (const value of ["", "---\npr: A", "---\npr: [A]\n---\n", "---\ncode: 'false'\n---\n"]) {
    tree.spec("alpha", { "phases/phase-1.md": value });
    expect(launchLayout(root, FILES_ONLY, "alpha", "1").ok).toBeFalse();
  }
});

test("a linked phase file cannot supply grouping evidence", () => {
  const { dir } = tree.spec("alpha", { "progress.md": line, "phases/other.md": entry });
  symlinkSync(join(dir, "phases/other.md"), join(dir, "phases/phase-1.md"));
  expect(launchLayout(root, FILES_ONLY, "alpha", "1").ok).toBeFalse();
});

test("a linked progress file cannot choose the phase list", () => {
  const { dir } = tree.spec("alpha", { "other.md": line, "phases/phase-1.md": entry });
  symlinkSync(join(dir, "other.md"), join(dir, "progress.md"));
  expect(launchLayout(root, FILES_ONLY, "alpha", "1").ok).toBeFalse();
});

test("a parked note in the checkout prevents planning", () => {
  tree.spec("alpha", { "progress.md": line, "phases/phase-1.md": entry, "in-flight/phase-1.md": "## Needs you\n- Parked now: Proceed?\n" });
  expect(launchLayout(root, FILES_ONLY, "alpha", "1")).toEqual({ ok: false, reason: "parked launch work" });
});
