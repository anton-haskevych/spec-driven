import { expect, test } from "bun:test";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import { phaseState } from "./factories";
import { claimant, claimDocument, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";

const doneStates = new Map([["alpha", { spec: { name: "alpha", dir: "/base/docs/specs/alpha" },
  hasProgress: true, phases: [phaseState({ id: "1", done: true })] }]]);

test("live and unknown source evidence precede terminal claim state", () => {
  const documents = [claimDocument()];
  const context = { baseStates: doneStates, worktrees: new Set<string>() };
  expect(heldClaimsFromSnapshot(documents, { ...context, snapshot: { sessions: [runtimeSession()], coverage: [] } })[0]?.status).toBe("live");
  expect(heldClaimsFromSnapshot(documents, { ...context, snapshot: { sessions: [], coverage: [] } })[0]?.status).toBe("unknown");
  expect(heldClaimsFromSnapshot(documents, { ...context, snapshot: { sessions: [], coverage: [{ source: codexSource, state: "complete" }] } })[0]?.status).toBe("done");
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
