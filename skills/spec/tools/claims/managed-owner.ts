import { isRecord } from "../core/frontmatter";
import { UNKNOWN } from "../core/people";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { type ClaimDocument } from "./document";
import { validClaimSha, type RemoteClaimDocument } from "./remote-documents";
import { sameHolder, type Holder } from "./remote-payload";

export interface Reservation {
  originKey?: string;
  local?: ClaimDocument;
  remote?: RemoteClaimDocument;
}

export type ClaimRequest = { spec: string; phase: string } & (
  | { action: "take" }
  | { action: "takeover" | "release"; expected: Reservation }
);

export interface ClaimActor {
  own: SessionRef;
  holder: Holder;
  workspace: string;
}

export function validHolder(value: unknown): value is Holder {
  return isRecord(value) && [value.host, value.user].every((s) =>
    typeof s === "string" && s && s === s.trim() && s !== UNKNOWN && !/[\r\n\0]/.test(s));
}

function generated(doc: ClaimDocument): boolean {
  const generation = doc.record.claimGeneration;
  return doc.record.schemaVersion === 1 && validHolder(doc.record.holder)
    && typeof generation === "string" && generation.length > 0 && generation === generation.trim();
}

function owned(doc: ClaimDocument, actor: ClaimActor): boolean {
  return generated(doc) && validHolder(doc.record.holder) && sameHolder(doc.record.holder, actor.holder)
    && sameSession(doc.claim.ref, actor.own) && doc.claim.workspace === actor.workspace;
}

export function matchingMirror(local: ClaimDocument, remote: RemoteClaimDocument, holder: Holder): boolean {
  const { document, sha } = remote;
  return generated(document) && sameHolder(remote.holder, holder) && validClaimSha(sha)
    && owned(local, { own: document.claim.ref, workspace: document.claim.workspace, holder })
    && local.record.originClaimSha === sha && local.record.claimGeneration === document.record.claimGeneration
    && local.claim.claimedAt === document.claim.claimedAt && local.claim.branch === document.claim.branch;
}

