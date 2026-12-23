import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { type ManagedClaimDeps } from "../claims/managed";
import { gitAt } from "../core/git";
import { readClaimDocuments } from "../claims/read-documents";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import type { Runner } from "../core/run";
import type { SessionRef } from "../runtime/sessions";
import { boardInputs, NOW, specFixture } from "./board-factories";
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

export function claimDeps(dir: string, runner: Runner, mirrored = true, own: SessionRef = claimant): ManagedClaimDeps {
  return {
    own, holder, runner, verifyLease: () => ({ ok: true, value: true }), now: () => NOW.toISOString(),
    read: async () => {
      const local = readClaimDocuments(join(dir, ".git/spec-board/claims"), claudeSource);
      if (!local.ok) return local;
      const inputs = { ...observations(dir, own), documents: local.value };
      if (!mirrored) return { ok: true, value: inputs };
      const head = gitAt(dir, runner).out(["rev-parse", "--verify", "HEAD"]);
      if (!head.ok) return head;
      inputs.worktrees = inputs.worktrees.map(tree => ({ ...tree, head: head.value }));
      const remote = await readRemoteClaimDocuments(dir, { read: readOriginClaims(runner), legacySource: () => claudeSource });
      return remote.ok ? { ok: true, value: { ...inputs, remoteDocuments: remote.value } } : remote;
    },
  };
}

