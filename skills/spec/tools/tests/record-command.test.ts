import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordCommand } from "../commands/record";
import { fakeCheckout, joinedCheckout, recordDeps } from "./command-deps";
import { fakeChanges } from "./fake-record";
import { FIELD_COMMAND, fieldPlan } from "../plan/ops/field";
import { planning } from "../plan/intents";
import { withCommits } from "./committed-tree";
import { createTree, JOINED_STUB, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

test("export without unjoin updates local files while keeping the joined record", async () => {
  const checkout = joinedCheckout(tree);
  const progress = tree.write("docs/specs/alpha/progress.md", JOINED_STUB + "\n- [ ] Phase 2 — Old → `phases/phase-2.md`\n");
  const before = checkout.record.tip;
  const line = await recordCommand(tree.root, ["export", "alpha"], recordDeps(checkout));
  expect(line).toBe("export: alpha written to files (2 phases, 5 tasks); still on the board");
  expect(readFileSync(progress, "utf8")).toContain("On the board since");
  expect(readFileSync(progress, "utf8")).toContain("Phase 3");
  expect(checkout.record.tip).toBe(before);
});

test("status reads what is here without fetching, and counts what waits", async () => {
  const checkout = joinedCheckout(tree), deps = recordDeps({ ...checkout, runner: withCommits(checkout.runner).runner });
  const status = () => recordCommand(tree.root, ["status"], deps);
  expect(await status()).toBe("record: no record fetched yet · not read by a session here yet · everything is sent");
  expect(checkout.record.fetches).toBe(0);
  const args = { spec: "alpha", key: "owner", value: "Taras" } as const;
  const saved = fakeChanges(checkout.record).save({ command: FIELD_COMMAND, args }, fieldPlan(args), planning);
  expect(saved.kind).toBe("saved");
  expect(await status()).toEndWith("1 change not sent yet");
});

test("record rejects bad arguments", async () => {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  const record = (...args: string[]) => recordCommand(tree.root, args, recordDeps(checkout));
  for (const args of [["drop", "1"], ["status", "x"], []]) expect(await record(...args)).toBe("usage: record status | export <spec> [--unjoin]");
});
