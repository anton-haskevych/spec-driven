import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { LaneRequest, LaneReview, PreparedLane } from "../../publish/managed-lane";
import type { LaneDecision } from "../../publish/managed-lane-attempt";
import { validReview } from "./lane-publication";
import { recordedRequest } from "./lane-release";
import { hash, type laneActor, type LaneReaders } from "./lane-request";
import { readEntry } from "./managed-entry-intent";
import { markerAt } from "./pre-send-recovery";
import { releasePath } from "./release-decision";

export type Actor = NonNullable<Awaited<ReturnType<typeof laneActor>>>;
export type Round = { file: string; prior?: Receipt };
export type Receipt = NonNullable<ReturnType<typeof readPreparation>>;

export function laneIdentity(actor: Actor, readers: LaneReaders) {
  const { cwd, common, active } = actor.bound;
  const { origin, entryTurn, commands } = readers.lane;
  return hash([actor.scope, cwd, common, active.executionPath, active.originalTurn, active.binding,
    active.selectionId, entryTurn, origin, [...commands].sort(([a], [b]) => a.localeCompare(b))]);
}

export function pendingCleanup(common: string, attempt: string) {
  const saved = parseJson(readEntry(attempt + ".scope") ?? "");
  if (isRecord(saved) && isRecord(saved.request) && typeof saved.request.spec === "string" && typeof saved.request.phase === "string")
    return releasePath(common, { spec: saved.request.spec, phase: saved.request.phase });
}

function encode(identity: string, request: LaneRequest, review: LaneReview, prior?: string) {
  return JSON.stringify({ request, review, seal: hash([identity, request, review, prior]) });
}

export function savePreparation(round: Round, identity: string, request: LaneRequest, review: LaneReview) {
  const text = encode(identity, request, review, round.prior?.rejection());
  const path = round.file + ".scope";
  return createExclusive(path, text, crypto.randomUUID()) || readEntry(path) === text;
}

function stamp(file: string) {
  return markerAt(file, 1048576n);
}

export function readPreparation(file: string, identity: string, spec: string, prior?: string) {
  const path = file + ".scope";
  const text = readEntry(path);
  const saved = parseJson(text ?? "");
  const marker = stamp(path);
  if (!text || !marker || !isRecord(saved) || !validReview(saved.review) || !isRecord(saved.request)
    || typeof saved.request.phase !== "string" || !recordedRequest(saved.request, { spec, phase: saved.request.phase, reply: false })) return;
  const { request, review } = saved;
  if (text !== encode(identity, request, review, prior) || request.head !== review.head
    || request.expected.local?.claim.branch !== review.branch || typeof request.mergeDate !== "string") return;
  const prepared: PreparedLane = { request: { ...request, head: review.candidate }, tips: review.tips, gates: review.gates };
  const intact = () => readEntry(path) === text && isDeepStrictEqual(stamp(path), marker);
  const pin = hash([text, marker]);
  const rejected = file + ".rejected";
  const sending = file + ".sending";
  const rejectionDigest = (bytes: string) => hash([pin, bytes, stamp(file), stamp(sending), readEntry(sending)]);
  const rejection = () => {
    const bytes = readEntry(file);
    const evidence = readEntry(rejected);
    if (bytes && stamp(file) && stamp(sending) && evidence && stamp(rejected) && evidence === rejectionDigest(bytes))
      return hash([evidence, stamp(rejected)]);
  };
  return { file, pin, request, review, prepared, intact, rejection, rejected, rejectionDigest };
}

export function scopedDecision(receipt: Receipt, current: () => Promise<boolean>, retry: boolean): LaneDecision {
  const { pin, file, review } = receipt;
  const sending = file + ".sending";
  return {
    retry,
    async authorize(proposal) {
      if (proposal.tree !== review.tree || !await current()) return;
      const digest = hash([pin, proposal]);
      if (createExclusive(sending, digest, crypto.randomUUID())) return digest;
    },
    async approved(proposal, digest) {
      return proposal.tree === review.tree && digest === hash([pin, proposal]) && !!stamp(sending)
        && readEntry(sending) === digest && await current();
    },
    rejected(bytes) {
      if (receipt.intact()) createExclusive(receipt.rejected, receipt.rejectionDigest(bytes), crypto.randomUUID());
    },
  };
}
