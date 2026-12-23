import { realpathSync } from "node:fs";
import type { RuntimeBoardInputs } from "../board/load";
import type { SessionRef } from "../runtime/sessions";
import { boardInputs, specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

export const target = { spec: "alpha", phase: "1" };
export const holder = { host: "laptop", user: "spec-tests" };
export const claimPath = ".git/spec-board/claims/alpha#1.json";

export function observations(dir: string, own: SessionRef = claimant): RuntimeBoardInputs {
  const cwd = realpathSync(dir);
  const spec = specFixture("alpha", { phases: [phaseState({ id: "1" })] });
  const { sessions, claims, ownSessionId, ...base } = boardInputs([spec], { currentPath: cwd });
  return {
    ...base, snapshot: {
      sessions: [runtimeSession(own, { cwd })],
      coverage: [codexSource, claudeSource, otherCodexSource].map((source) => ({ source, state: "complete" })),
    },
    claims: [], documents: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set(), baseStates: base.states, local: [], remote: [],
    worktrees: [{ path: cwd, head: "a".repeat(40), branch: "main", locked: false, detached: false, prunable: false, isMain: true }],
  };
}
