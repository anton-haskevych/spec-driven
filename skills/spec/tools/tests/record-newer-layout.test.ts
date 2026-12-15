import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ownerCommand } from "../commands/owner";
import { phaseCommand } from "../commands/phase";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { OLDER_PLUGIN } from "../record/write";
import { fieldWriteDeps, joinedCheckout, phaseDeps } from "./command-deps";
import { seedRecord } from "./fake-record";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function newerRecord() {
  const checkout = joinedCheckout(tree);
  const tip = seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT + 1 } });
  return { checkout, tip };
}

test("a phase write refuses a newer record and leaves the phase file alone", async () => {
  const { checkout, tip } = newerRecord();
  const file = join(tree.root, "docs/specs/alpha/phases/phase-3.md");
  const before = readFileSync(file, "utf8");
  const line = await phaseCommand(tree.root, ["set", "alpha", "3", "--title", "Renamed"], undefined, phaseDeps(checkout));
  expect(line).toBe(`phase set: ${OLDER_PLUGIN}`);
  expect(readFileSync(file, "utf8")).toBe(before);
  expect(checkout.record.tip).toBe(tip);
});

test("a spec field refuses a newer record without trying to land on main", async () => {
  const { checkout, tip } = newerRecord();
  const line = await ownerCommand(tree.root, ["alpha", "Taras"], checkout.runner, fieldWriteDeps(checkout));
  expect(line).toBe(`owner: refused, nothing written. ${OLDER_PLUGIN}`);
  expect(checkout.record.tip).toBe(tip);
});
