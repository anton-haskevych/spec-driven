import { expect, test } from "bun:test";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import { phaseState } from "./factories";
import type { SourceCoverage, SourceRef } from "../runtime/sessions";
import { claimant, claimDocument, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const doneStates = new Map([["alpha", { spec: { name: "alpha", dir: "/base/docs/specs/alpha" },
  hasProgress: true, phases: [phaseState({ id: "1", done: true })] }]]);

test("live and unknown source evidence precede terminal claim state", () => {
  const documents = [claimDocument()];
  const context = { baseStates: doneStates, worktrees: new Set<string>() };
  expect(heldClaimsFromSnapshot(documents, { ...context, snapshot: { sessions: [runtimeSession()], coverage: [] } })[0]?.status).toBe("live");
  expect(heldClaimsFromSnapshot(documents, { ...context, snapshot: { sessions: [], coverage: [] } })[0]?.status).toBe("unknown");
});

test("a session missing from a list proves its end only for Claude, and only on one complete list of its own home", () => {
  const unavailable = { source: claudeSource, state: "unavailable", reason: "offline" } as const;
  const complete = { source: claudeSource, state: "complete" } as const;
  const missing = (source: SourceRef, ...coverage: SourceCoverage[]) => heldClaimsFromSnapshot([claimDocument({ ref: { source, id: "same" } })], {
    baseStates: doneStates, worktrees: new Set(), snapshot: { sessions: [runtimeSession({ source: otherCodexSource, id: "same" })], coverage } })[0]?.status;
  expect(missing(claudeSource, complete, { source: codexSource, state: "unavailable", reason: "offline" })).toBe("done");
  for (const coverage of [[], [unavailable], [complete, complete], [{ source: codexSource, state: "complete" } as const]]) expect(missing(claudeSource, ...coverage)).toBe("unknown");
  expect(missing(codexSource, { source: codexSource, state: "complete" })).toBe("unknown");
});

test("qualified local projection retains all rows and their original raw documents", () => {
  const documents = [claimDocument(), claimDocument({ ref: { source: claudeSource, id: claimant.id } })];
  const before = JSON.stringify(documents);
  const rows = heldClaimsFromSnapshot(documents, { baseStates: new Map(), worktrees: new Set(["/repo"]),
    snapshot: { sessions: [runtimeSession()], coverage: [{ source: codexSource, state: "complete" },
      { source: claudeSource, state: "complete" }] } });
  expect(rows.map(({ status }) => status)).toEqual(["live", "closed"]);
  expect(rows[0]?.document).toBe(documents[0]);
  expect(rows[1]?.document.record).toBe(documents[1]?.record);
  expect(JSON.stringify(documents)).toBe(before);
});
