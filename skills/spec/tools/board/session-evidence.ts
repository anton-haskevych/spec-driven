import { prClaimGroup } from "../claims/pr-claim";
import { basename } from "node:path";
import { parseLaunchTitle } from "../launch/title";
import { sameSession, sessionKey } from "../runtime/identity";
import type { RuntimeSession, SessionRef } from "../runtime/sessions";
import { sameHost, type SessionDoc } from "../sessions/session-doc";
import type { RuntimeBoardInputs } from "./load";
import type { RuntimeBoardClaim } from "./runtime-claim-inputs";
import type { SessionAttribution } from "./session-attribution";

export interface SessionEvidence {
  ref: SessionRef;
  host: string;
  since: string;
  person?: string;
  tree: string;
  spec?: string;
  phase?: string;
  mode?: string;
  observed?: RuntimeSession;
  doc?: SessionDoc;
  held?: RuntimeBoardClaim;
}

function localHolder(inputs: RuntimeBoardInputs, { claim }: RuntimeBoardClaim) {
  return inputs.remoteDocuments?.find(({ holder, document: { claim: other } }) =>
    sameHost(holder.host, inputs.thisHost) && claim.spec === other.spec && claim.phase === other.phase && sameSession(claim.ref, other.ref))?.holder;
}

export function sessionEvidence(inputs: RuntimeBoardInputs, attribution: SessionAttribution<RuntimeSession>): SessionEvidence[] {
  if (inputs.prs === "local") return [];
  const docs = new Set(inputs.sessionDocs);
  const rows: SessionEvidence[] = [];
  const scoped = [...attribution.bySpec].flatMap(([spec, sessions]) => sessions.map(observed => ({ spec, observed })));
  const all = [...scoped, ...attribution.unattributed.map(observed => ({ spec: undefined, observed }))];
  const seen = new Map(all.map(({ observed }) => [sessionKey(observed.ref), observed]));
  const claimed = new Set<RuntimeSession>();
  for (const held of inputs.claimsByPhase.values()) {
    if (held.status === "closed") continue;
    const { ref, spec, phase, workspace } = held.claim;
    const holder = held.status === "remote" ? held.holder : localHolder(inputs, held);
    const host = holder?.host ?? inputs.thisHost;
    const observed = held.status === "remote" ? undefined : seen.get(sessionKey(ref));
    if (observed) claimed.add(observed);
    const doc = [...docs].find(d => sameHost(d.host, host) && sameSession(d.ref, ref) && d.spec === spec && (!holder || d.who === holder.user));
    if (doc) docs.delete(doc);
    const since = observed?.changedAt ?? doc?.lastWriteAt ?? held.claim.claimedAt;
    rows.push({ ref, host, since, person: holder?.user ?? doc?.who, spec, phase, tree: doc?.tree ?? basename(workspace),
      mode: prClaimGroup(phase) ? "babysit" : "execute", observed, doc, held });
  }
  for (const { observed, spec } of all) {
    if (claimed.has(observed)) continue;
    const { ref, name, cwd } = observed;
    const doc = [...docs].find(d => sameHost(d.host, inputs.thisHost) && sameSession(d.ref, ref) && (!d.spec || d.spec === spec));
    if (doc) docs.delete(doc);
    const title = name && parseLaunchTitle(name);
    const launch = title && title.spec === spec ? title : undefined;
    rows.push({ ref, since: observed.changedAt, host: inputs.thisHost, person: doc?.who, spec, tree: doc?.tree ?? basename(cwd),
      mode: doc?.mode ?? launch?.sub, phase: doc ? undefined : launch?.phase, observed, doc });
  }
  for (const doc of docs) rows.push({ ref: doc.ref, since: doc.lastWriteAt, host: doc.host, person: doc.who, spec: doc.spec, tree: doc.tree, mode: doc.mode, doc });
  return rows;
}
