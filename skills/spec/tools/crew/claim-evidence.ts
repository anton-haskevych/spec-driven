import { codexThread } from "../runtime/identity";
import { realpathSync } from "node:fs";
import type { Claim as StoredClaim } from "../claims/store";
import { callerContext } from "../runtime/caller-context";
import { livenessOf, type Liveness } from "../runtime/liveness";
import type { CrewDeps } from "./deps";
import { askCodex, currentReadings, readRecords } from "./held-work";
import { claimFacts, type CodexReading } from "./worker-facts";

type Claim = Pick<StoredClaim, "sessionId">;

// The session list of a Claude command already answers for Claude sessions. Only the rest needs evidence.
const needsEvidence = ({ sessionId }: Claim) => !!callerContext() || codexThread(sessionId) !== undefined;

// What is known about the sessions behind these claims, by session id. Without crew records nobody can be judged.
export async function claimEvidence(deps: CrewDeps, commonDir: string, claims: readonly Claim[]): Promise<ReadonlyMap<string, Liveness>> {
  const asked = claims.filter(needsEvidence);
  if (!asked.length) return new Map();
  const repository = realpathSync.native(commonDir);
  const records = readRecords(repository);
  const codex = typeof records === "string" ? [] : await askCodex(deps, repository, records, new Set(asked.map(claim => claim.sessionId)));
  return judgeClaims(deps, repository, asked, codex);
}

export function judgeClaims(deps: CrewDeps, repository: string, claims: readonly Claim[], codex: readonly CodexReading[]): Map<string, Liveness> {
  const readings = currentReadings(deps, repository, codex);
  return new Map(claims.map(claim => [claim.sessionId, livenessOf(claimFacts(readings, { claim, status: "unknown" }))]));
}
