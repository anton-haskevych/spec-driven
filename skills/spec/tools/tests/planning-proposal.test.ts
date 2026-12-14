import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { intactPrep } from "../runtime/codex/planning-entry-local";
import { creationProposal } from "../runtime/codex/planning-proposal";
import { sequencedRunner } from "./stub-runner";

test("creation and review share the exact ordered bytes, including the final newline", () => {
  const draft = [{ path: "design.md", text: "Exact.\r\n" }, { path: "technical.md", text: "Two  spaces.\n" }];
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify(draft), "hex");
  expect(creationProposal(draft)).toBe("Local plan " + digest + "\n\n## design.md\n\nExact.\r\n\n\n## technical.md\n\nTwo  spaces.\n");
});

test("unreadable or rewritten history cannot authorize a proposal", () => {
  for (const [stub, research] of [
    [{ stdout: "changed" }, {}], [{}, { stdout: "changed" }], [{ code: 1 }, {}], [{}, { stderr: "warning" }],
  ] as const) {
    const runner = sequencedRunner([[["git", "merge-base"], [{}]], [["git", "log"], [stub, research]]]);
    expect(intactPrep(gitAt("/pilot", runner), "cart", "a".repeat(40), "b".repeat(40))).toBeFalse();
  }
});
