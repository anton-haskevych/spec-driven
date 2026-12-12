import { expect, test } from "bun:test";
import type { HandoffRequest } from "../commands/managed-handoff";
import { runCycleEntry } from "../runtime/codex/cycle-entry";
import { target } from "./claims-managed-fixture";
import { claimDocument } from "./runtime-claim-factories";

const entry = { cwd: "/repo", runtime: "codex", codexRoot: "/same", claudeRoot: "/same", revision: "stale" } as const;
const request: HandoffRequest = {
  ...target, expected: { local: claimDocument({ branch: "feat/alpha" }) }, head: "a".repeat(40),
  defaultBranch: "main", docs: "branch", plan: { kind: "files" }, note: "next",
};
const generation = crypto.randomUUID();
const recovery = { generation, handoff: { request, main: "b".repeat(40), board: null } };

test.each(["reconcile-handoff", "finish-handoff"] as const)("%s pins the original writer generation before discovery", async (action) => {
  const operation = { action, generation, recovery };
  expect(await runCycleEntry({ ...entry, operation: { ...operation, generation: crypto.randomUUID() } }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("generation") });
  expect(await runCycleEntry({ ...entry, operation }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("installed paths") });
});
