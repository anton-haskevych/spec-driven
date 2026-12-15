import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { pilotCommandRefusal, type LocalPilot } from "../runtime/workflow-capabilities";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { createTree } from "./tree";

test("pilot commands refuse joined changes without touching the checkout or record", async () => {
  const tree = createTree();
  try {
    const checkout = joinedCheckout(tree);
    const alpha: LocalPilot = { kind: "local-pilot", mode: "execute", spec: "alpha", phase: "2" };
    const deps = phaseDeps(checkout);
    checkout.record.fetchTip();
    const tip = checkout.record.tip;
    const files = ["progress.md", "phases/phase-2.md"];
    const read = () => files.map(path => readFileSync(join(tree.root, "docs/specs/alpha", path), "utf8"));
    const before = read();
    for (const argv of [["tick", "alpha", "2", "2.3"], ["park", "alpha", "2", "question"], ["unpark", "alpha", "2", "answer"]]) {
      expect(pilotCommandRefusal(["phase", ...argv], alpha)).toBeUndefined();
      expect(await phaseCommand(tree.root, argv, alpha, deps)).toBe(`phase ${argv[0]}: alpha is on the board; a Codex pilot can't write it yet`);
      expect(read()).toEqual(before);
      expect(checkout.record.tip).toBe(tip);
    }
  } finally { tree.cleanup(); }
});
