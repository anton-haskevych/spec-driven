import { expect, test } from "bun:test";
import { inspectHandoffIntent } from "../commands/handoff-intent";
import { verifyEndGeneration } from "../runtime/codex/managed-end";
import type { SessionSnapshot } from "../runtime/sessions";
import { holder, target } from "./claims-managed-fixture";
import { claimant, claudeSource, runtimeSession } from "./runtime-claim-factories";
import { strictRunner } from "./stub-runner";

const lookup = { ...target, generation: crypto.randomUUID() };
const live = runtimeSession();
const complete = { source: claimant.source, state: "complete" } as const;

test("handoff intent requires one current session and complete coverage before accessing Git state", async () => {
  const snapshots: SessionSnapshot[] = [
    { sessions: [], coverage: [complete] },
    { sessions: [live, live], coverage: [complete] },
    { sessions: [{ ...live, cwd: "/other" }], coverage: [complete] },
    { sessions: [runtimeSession({ ...claimant, source: claudeSource })], coverage: [complete] },
    { sessions: [live], coverage: [] },
    { sessions: [live], coverage: [complete, complete] },
    { sessions: [live], coverage: [{ ...complete, state: "verified-absent" }] },
    { sessions: [live], coverage: [complete, { source: claudeSource, state: "unavailable", reason: "missing" }] },
  ];
  const runner = strictRunner([]);
  for (const value of snapshots) {
    const result = await inspectHandoffIntent("/repo", lookup, {
      own: claimant, holder, runner, async refreshSessions() { return { ok: true, value }; },
    });
    expect(result.ok).toBeFalse();
  }
  expect(runner.calls).toEqual([]);
});

test("managed handoff refuses a blank or padded writer generation", () => {
  const request = {
    ...target, head: "a".repeat(40), expected: {}, docs: "main", defaultBranch: "main", plan: { kind: "files" }, note: null,
  } as const;
  for (const generation of ["", " ", " " + lookup.generation]) {
    expect(verifyEndGeneration({ action: "handoff", request, generation }).ok).toBeFalse();
  }
});
