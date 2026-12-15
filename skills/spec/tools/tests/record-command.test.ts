import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordCommand } from "../commands/record";
import type { LocalPilot } from "../runtime/workflow-capabilities";
import { run } from "../spec";
import { fakeCheckout, joinedCheckout, recordDeps } from "./command-deps";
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

test("status reads the local state without fetching and sync distinguishes an empty origin from offline", async () => {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  const record = (action: string) => recordCommand(tree.root, [action], recordDeps(checkout));
  expect(await record("status")).toBe("record: no record fetched yet · no local copy · nothing queued");
  expect(checkout.record.fetches).toBe(0);
  expect(await record("sync")).toBe("record: no record on origin yet · nothing queued");
  checkout.record.offline = true;
  expect(await record("sync")).toBe("record: origin unreachable; no local copy · nothing queued");
});

test("record rejects bad arguments and remains unavailable in a local pilot", async () => {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  const record = (...args: string[]) => recordCommand(tree.root, args, recordDeps(checkout));
  expect(await record("drop", "x")).toBe("usage: record status | sync | drop <n> | export <spec> [--unjoin]");
  expect(await record()).toBe("usage: record status | sync | drop <n> | export <spec> [--unjoin]");
  const pilot: LocalPilot = { kind: "local-pilot", mode: "execute", spec: "alpha", phase: "1" };
  expect(await run(["record", "status"], tree.root, { workflow: pilot })).toContain("record unavailable in local-pilot");
});
