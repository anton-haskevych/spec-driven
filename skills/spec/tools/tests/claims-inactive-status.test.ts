import { expect, test } from "bun:test";
import { inactiveClaimStatus } from "../claims/inactive-status";
import { claimDocument } from "./runtime-claim-factories";
import { phaseState } from "./factories";

test("inactive status preserves done before gone before closed", () => {
  const { claim } = claimDocument();
  const baseStates = new Map([["alpha", { spec: { name: "alpha", dir: "/base/docs/specs/alpha" },
    hasProgress: true, phases: [phaseState({ id: "1", done: true })] }]]);
  expect(inactiveClaimStatus(claim, { baseStates, worktrees: new Set() })).toBe("done");
  expect(inactiveClaimStatus(claim, { baseStates: new Map(), worktrees: new Set() })).toBe("gone");
  expect(inactiveClaimStatus(claim, { baseStates: new Map(), worktrees: new Set(["/repo"]) })).toBe("closed");
});
