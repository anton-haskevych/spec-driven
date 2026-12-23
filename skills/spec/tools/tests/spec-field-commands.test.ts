import { expect, test } from "bun:test";
import { focusCommand } from "../commands/focus";
import { ownerCommand } from "../commands/owner";
import { specDocPath } from "../plan/kinds";
import { RECORD_LAYOUT } from "../record/layout";
import { fieldWriteDeps, joinedCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { specDoc } from "./record-factories";
import { createTree } from "./tree";

test("owner changes preserve a concurrent status edit and refusals do not move the record", async () => {
  const tree = createTree();
  try {
    const checkout = joinedCheckout(tree);
    const { runner, record } = checkout;
    const deps = fieldWriteDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: "s1" } });
    const path = specDocPath("alpha");
    record.racerBeforeNextPush = () => {
      seedRecord(record, { [path]: specDoc({ name: "alpha", phases: ["2", "3"], layout: RECORD_LAYOUT, status: "paused" }) });
    };
    expect(await ownerCommand(tree.root, ["alpha", "Taras"], runner, deps)).toStartWith("owner: alpha is Taras");
    expect(docOf(record, path)).toMatchObject({ status: "paused", owner: "Taras" });
    const before = record.tip;
    expect(await ownerCommand(tree.root, ["alpha", "Taras"], runner, deps)).toBe("owner: alpha is already Taras");
    expect(await focusCommand(tree.root, ["move", "alpha", "must"], runner, deps)).toBe("focus move: alpha is not in focus");
    expect(record.tip).toBe(before);
    expect(await ownerCommand(tree.root, ["alpha", "none"], runner, deps)).toBe("owner: alpha has no owner · saved here, not sent yet");
    expect(docOf(record, path)).not.toHaveProperty("owner");
    expect(docOf(record, path)).toHaveProperty("status", "paused");
  } finally { tree.cleanup(); }
});
