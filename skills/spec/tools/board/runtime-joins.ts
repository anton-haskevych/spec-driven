import { sameSession } from "../runtime/identity";
import type { RuntimeSession, SessionSnapshot } from "../runtime/sessions";
import { ownerOf } from "../workspaces/owner";
import { rowKey } from "../core/row-key";
import type { RuntimeClaimView } from "./runtime-attribution";
import type { SessionAttribution } from "./session-attribution";

export interface RuntimeSessionTarget {
  spec: string;
  phase?: string;
  workspace?: string;
}

export interface RuntimeSessionJoinInputs<Claim extends RuntimeClaimView = RuntimeClaimView> {
  snapshot: SessionSnapshot;
  claimsByPhase: ReadonlyMap<string, Claim>;
  worktreePaths: readonly string[];
  attribution: SessionAttribution<RuntimeSession>;
}

export type RuntimeSessionEvidence =
  | { kind: "observed"; observation: RuntimeSession }
  | { kind: "remote" | "closed" | "unknown" | "unobserved" };

export interface RuntimeSessionJoin<Row, Claim extends RuntimeClaimView = RuntimeClaimView> {
  row: Row;
  claim: Claim | undefined;
  session: RuntimeSessionEvidence;
}

export function attachRuntimeSessions<Row extends RuntimeSessionTarget, Claim extends RuntimeClaimView>(
  rows: readonly Row[], inputs: RuntimeSessionJoinInputs<Claim>,
): RuntimeSessionJoin<Row, Claim>[] {
  const scoped = inputs.snapshot.sessions.filter((session) => ownerOf(session.cwd, inputs.worktreePaths) !== undefined);
  return rows.map((row) => {
    const claim = inputs.claimsByPhase.get(rowKey(row));
    return { row, claim, session: claimedSession(claim, scoped) ?? workspaceSession(row, inputs) };
  });
}

function claimedSession(claim: RuntimeClaimView | undefined, sessions: readonly RuntimeSession[]): RuntimeSessionEvidence | undefined {
  if (!claim) return undefined;
  if (claim.status === "remote") return { kind: "remote" };
  const observation = sessions.find((session) => sameSession(claim.claim.ref, session.ref));
  if (observation) return { kind: "observed", observation };
  return { kind: claim.status === "closed" ? "closed" : "unknown" };
}

function workspaceSession(row: RuntimeSessionTarget, inputs: RuntimeSessionJoinInputs): RuntimeSessionEvidence {
  const candidates = row.workspace === undefined ? [] : (inputs.attribution.bySpec.get(row.spec) ?? [])
    .filter((session) => ownerOf(session.cwd, inputs.worktreePaths) === row.workspace);
  const observation = candidates.toSorted((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt))[0];
  if (observation) return { kind: "observed", observation };
  const coverage = inputs.snapshot.coverage;
  return { kind: coverage.length > 0 && coverage.every((entry) => entry.state !== "unavailable") ? "unobserved" : "unknown" };
}
