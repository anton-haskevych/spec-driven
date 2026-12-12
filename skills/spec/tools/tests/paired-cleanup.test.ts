import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { runPairedCleanup, type CleanupRequest } from "../runtime/codex/paired-cleanup";

test("caller-provided session evidence, ambiguous intent and incompatible aliases stop before native discovery", async () => {
  const cwd = realpathSync.native(process.cwd());
  const head = "a".repeat(40);
  const base = { url: "/fixture/origin", head, branch: "main" };
  const operation = { action: "create", path: "/fixture/checkout", branch: "feat/checkout", generation: crypto.randomUUID(), base, head } as const;
  const input: CleanupRequest = { cwd, revision: "sha256:" + "1".repeat(64), entry: "spec-execute", operation };
  const prune = { ...operation, action: "prune", evidence: "in origin/main" } as const;
  const calls: string[] = [];
  const attempts: CleanupRequest[] = [
    { ...input, operation: prune },
    { ...input, operation: prune, entry: "spec-handoff" },
    { ...input, entry: "spec-handoff" },
    { ...input, entry: "spec" },
    { ...input, operation: { ...operation, generation: "" } },
    { ...input, operation: { ...operation, head: "main" } },
    { ...input, operation: { ...operation, base: { ...base, head: "main" } } },
    ...["own", "expectedOwn", "selectionId", "executionPath", "read", "readHost", "restarted"].map(key => ({
      ...input, [key]: "forged", async readApproval() { calls.push("approval"); throw Error("unexpected approval"); },
    })),
  ];
  for (const attempt of attempts) expect(await runPairedCleanup(attempt)).toEqual({
    ok: false, reason: expect.stringContaining("exact cleanup authority"),
  });
  expect(calls).toBeEmpty();
});
