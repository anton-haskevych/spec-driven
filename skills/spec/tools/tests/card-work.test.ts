import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { readCardDoc } from "../cards/card-doc";
import { cardCommand } from "../commands/card";
import { SETTINGS_FILE } from "../playbook/settings";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { withCommits } from "./committed-tree";
import { docOf } from "./fake-record";
import { fetchMain } from "./pin-default";
import { createTree, withSettings, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const path = "cards/0/c1.json";
const add = ["add", "Switch on", "--quote", "Enable it", "--app", "codex"];

function board() {
  withSettings(tree);
  const tip = "a".repeat(40);
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: [...fetchMain(tip), [["git", "rev-parse", "--show-prefix"], {}]] });
  const { runner, write } = withCommits(checkout.runner);
  write(tip, SETTINGS_FILE, "---\ndocs: main\nboard: { record: on }\n---\n");
  const deps = phaseDeps({ ...checkout, runner, env: {} });
  return { record: checkout.record, card: (...args: string[]) => cardCommand(tree.root, args, deps) };
}

test("add stores the kind as one tag readable by the strict card reader", async () => {
  const { card, record } = board();
  expect(await card(...add, "--tag", "Area", "--work", "setup")).toContain("c1 added");
  expect(readCardDoc(docOf(record, path)).doc?.tags).toEqual(["Area", "Work: setup"]);
});

test("questions, checks and conflicting tags never create a card or origin", async () => {
  const { card, record } = board();
  for (const kind of ["check", "ask"]) expect(await card(...add, "--work", kind)).toContain("idea.md");
  expect(await card(...add, "--tag", "wOrK: design", "--work", "setup")).toContain("one work kind");
  expect(record.tip).toBeUndefined();
});
