import { decodeClaimRecord } from "../claims/document";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { appName } from "../runtime/identity";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { sameHost, type SessionDoc } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import type { BoardInputs } from "./inputs";
import type { ObservedBoard } from "./observed";
import type { PersonClaim, PersonSessionDoc } from "./people";

type Documents = Pick<BoardInputs, "sessionDocs" | "thisHost">;
type Claims = Pick<BoardInputs, "claims"> | ObservedBoard;

export function docOf(inputs: Documents, ref: SessionRef): SessionDoc | undefined {
  return inputs.sessionDocs.find((doc) => sameHost(doc.host, inputs.thisHost) && sameSession(doc.ref, ref));
}

export function localClaim({ claims }: Pick<BoardInputs, "claims">, ref: SessionRef, spec?: string) {
  return claims.find(({ status, claim }) => status !== "remote" && (spec === undefined || claim.spec === spec)
    && sameSession(legacyClaudeRef(claim.sessionId), ref))?.claim;
}

// A registration reports activity. Only an exact match to a remote holder supplies its phase.
export function remoteWork(inputs: Documents & Claims, spec: string): { claims: PersonClaim[]; sessions: PersonSessionDoc[] } {
  if ("evidence" in inputs) {
    const claims: PersonClaim[] = [], sessions: PersonSessionDoc[] = [];
    for (const e of inputs.evidence) {
      if (e.spec !== spec || (e.held?.status !== "remote" && sameHost(e.host, inputs.thisHost))) continue;
      const app = appName(e.ref);
      if (e.doc) sessions.push({ person: e.doc.who, app, host: e.host, tree: e.tree, mode: e.mode ?? e.doc.mode, phase: e.phase, since: e.doc.lastWriteAt });
      else if (e.held?.status === "remote") claims.push({ user: e.held.holder.user, app, host: e.host, phase: e.held.claim.phase, since: e.held.claim.claimedAt });
    }
    return { claims, sessions };
  }
  const remote = inputs.claims.flatMap((held) => {
    if (held.status !== "remote" || held.claim.spec !== spec || !held.holder) return [];
    const { claim, holder } = held;
    const decoded = decodeClaimRecord(claim, CLAUDE_CODE_SOURCE);
    const ref = decoded.ok ? decoded.value.claim.ref : undefined;
    return [{ holder, ref, phase: claim.phase, since: claim.claimedAt }];
  });
  const shown = new Set<typeof remote[number]>();
  const sessions = inputs.sessionDocs.filter((doc) => doc.spec === spec && !sameHost(doc.host, inputs.thisHost)).map((doc) => {
    const held = remote.find(({ holder, ref }) => sameHost(doc.host, holder.host) && doc.who === holder.user && ref && sameSession(doc.ref, ref));
    if (held) shown.add(held);
    return { person: doc.who, mode: doc.mode, host: doc.host, tree: doc.tree, ...(held ? { phase: held.phase } : {}), since: doc.lastWriteAt };
  });
  const claims = remote.flatMap((held) => shown.has(held) ? [] : [{ user: held.holder.user, phase: held.phase, since: held.since }]);
  return { claims, sessions };
}
