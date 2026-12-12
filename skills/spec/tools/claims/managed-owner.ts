import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import { sameSession } from "../runtime/identity";
import { sessionPresence } from "../runtime/session-presence";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { decodeClaimRecord, type ClaimDocument, type StoredSessionClaim } from "./document";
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

export interface TakeContext extends ClaimActor {
  snapshot: SessionSnapshot;
  branch?: string;
  now: string;
}

type RecordFields = ClaimDocument["record"];
export type ClaimChange =
  | { kind: "taken"; local: RecordFields; remote: RecordFields }
  | { kind: "recovered"; local: RecordFields }
  | { kind: "released" | "displaced" | "already-yours" | "unheld" };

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

function priorOwner({ record, claim }: ClaimDocument) {
  return {
    ...claim.ref, ref: record.ref ?? claim.ref,
    ...(record.holder !== undefined && { holder: record.holder }),
    ...(record.claimGeneration !== undefined && { generation: record.claimGeneration }),
  };
}

function replacement(previous: ClaimDocument | undefined, claim: StoredSessionClaim, holder: Holder, generation: string): RecordFields {
  const record = { ...previous?.record };
  if (record.takenFrom !== undefined) {
    record.takeoverHistory = [...(Array.isArray(record.takeoverHistory) ? record.takeoverHistory : []), record.takenFrom];
  }
  for (const key of ["sessionId", "sessionName", "branch", "originClaimSha", "originKey", "takenFrom"]) delete record[key];
  return {
    ...record, schemaVersion: 1, ...claim, holder, claimGeneration: generation,
    ...(previous ? { takenFrom: priorOwner(previous) } : {}),
  };
}

function planRelease({ local, remote }: Reservation, actor: ClaimActor): Result<ClaimChange> {
  const mine = remote && sameHolder(remote.holder, actor.holder) && sameSession(remote.document.claim.ref, actor.own);
  if (!local || !owned(local, actor)) {
    if (mine) return { ok: false, reason: "origin reservation has no verified local copy" };
    return { ok: true, value: { kind: "unheld" } };
  }
  if (!remote || matchingMirror(local, remote, actor.holder)) return { ok: true, value: { kind: "released" } };
  if (mine || remote.sha === local.record.originClaimSha || remote.document.record.claimGeneration === local.record.claimGeneration) {
    return { ok: false, reason: "origin generation changed or unverified" };
  }
  return { ok: true, value: { kind: "displaced" } };
}

function validatePair({ local, remote, originKey }: Reservation): string | undefined {
  if (remote && (!originKey || !validHolder(remote.holder) || !validHolder(remote.document.record.holder)
    || !sameHolder(remote.document.record.holder, remote.holder) || !validClaimSha(remote.sha)
    || remote.document.record.originClaimSha !== undefined || remote.document.record.originKey !== undefined)) {
    return "invalid origin reservation evidence";
  }
  for (const doc of [local, remote?.document]) {
    if (doc?.record.takeoverHistory !== undefined && !Array.isArray(doc.record.takeoverHistory)) return "invalid takeover history";
    if (doc?.record.holder !== undefined && !validHolder(doc.record.holder)) return "invalid reservation holder";
    if (doc?.record.claimGeneration !== undefined && !generated(doc)) return "invalid reservation generation";
  }
  if (local && (local.record.originClaimSha !== undefined || local.record.originKey !== undefined)
    && (!remote || !generated(local) || !originKey || local.record.originKey !== originKey
      || typeof local.record.originClaimSha !== "string" || !validClaimSha(local.record.originClaimSha))) {
    return "missing or changed origin for local mirror";
  }
}

function canReplace(pair: Reservation, actor: TakeContext, explicit: boolean): string | undefined {
  const { local, remote } = pair;
  const state = local && sessionPresence(local.claim.ref, actor.snapshot);
  if (state === "unknown") return "claimant source unavailable";
  if (explicit) return;
  if (remote && !(local && matchingMirror(local, remote, actor.holder) && state === "absent")) {
    return "origin reservation requires explicit takeover";
  }
  if (local && (!generated(local) || !validHolder(local.record.holder) || !sameHolder(local.record.holder, actor.holder)
    || (state !== "absent" && !owned(local, actor)))) return "local reservation requires explicit takeover";
}

export function planClaim(pair: Reservation, request: ClaimRequest, actor: TakeContext, pendingTakeover = false): Result<ClaimChange> {
  const { local, remote, originKey } = pair;
  const { spec, phase } = request;
  const { own, holder, workspace, snapshot, branch, now } = actor;
  const invalid = validatePair(pair);
  if (invalid) return { ok: false, reason: invalid };
  if (pendingTakeover && (request.action !== "takeover" || !remote || !local || !owned(remote.document, actor))) {
    return { ok: false, reason: "interrupted takeover requires the new owner and a fresh takeover preview" };
  }
  if (request.action === "release") {
    const planned = planRelease(pair, actor);
    if (!planned.ok || planned.value.kind === "unheld") return planned;
    if (request.expected.originKey !== originKey || !isDeepStrictEqual(local, request.expected.local)
      || (planned.value.kind === "released" && !isDeepStrictEqual(remote, request.expected.remote))) {
      return { ok: false, reason: "release preview changed; refresh the reservation" };
    }
    return planned;
  }
  if (request.action === "takeover" && ((!local && !remote) || request.expected.originKey !== originKey
    || !isDeepStrictEqual(local, request.expected.local) || !isDeepStrictEqual(remote, request.expected.remote))) {
    return { ok: false, reason: "takeover preview changed; refresh the reservation" };
  }
  if (remote && owned(remote.document, actor)) {
    if (remote.document.claim.branch !== branch) return { ok: false, reason: "reservation branch changed" };
    if (!local) return { ok: true, value: { kind: "recovered", local: remote.document.record } };
    if (pendingTakeover) {
      const generation = remote.document.record.claimGeneration;
      if (typeof generation !== "string" || sessionPresence(local.claim.ref, snapshot) === "unknown") {
        return { ok: false, reason: "cannot verify prior claimant or replacement" };
      }
      const record = replacement(local, remote.document.claim, holder, generation);
      const decoded = decodeClaimRecord(record);
      return decoded.ok ? { ok: true, value: { kind: "recovered", local: record } } : decoded;
    }
    if (!matchingMirror(local, remote, holder)) return { ok: false, reason: "origin and local reservation generations differ" };
    return { ok: true, value: { kind: "already-yours" } };
  }
  if (!originKey && local && owned(local, actor)) return { ok: true, value: { kind: "already-yours" } };
  const refusal = canReplace(pair, actor, request.action === "takeover");
  if (refusal) return { ok: false, reason: refusal };
  const sessionName = snapshot.sessions.find((s) => sameSession(s.ref, own))?.name;
  const claim = { spec, phase, workspace, ref: own, claimedAt: now, ...(branch && { branch }), ...(sessionName && { sessionName }) };
  const generation = crypto.randomUUID();
  const nextLocal = replacement(local ?? remote?.document, claim, holder, generation);
  const nextRemote = replacement(remote?.document, claim, holder, generation);
  for (const record of [nextLocal, nextRemote]) {
    const decoded = decodeClaimRecord(record);
    if (!decoded.ok) return decoded;
  }
  return { ok: true, value: { kind: "taken", local: nextLocal, remote: nextRemote } };
}
