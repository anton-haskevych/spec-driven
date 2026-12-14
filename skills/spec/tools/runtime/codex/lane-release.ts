import { isDeepStrictEqual } from "node:util";
import { decodeClaimRecord } from "../../claims/document";
import { decodeRemoteClaimDocument } from "../../claims/remote-documents";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { laneAttempt } from "../../publish/managed-lane-attempt";
import type { LaneRequest } from "../../publish/managed-lane";
import { preparation, publicationDecision } from "./lane-publication";
import { hash, laneActor, type LaneReaders } from "./lane-request";
import { readEntry } from "./managed-entry-intent";
import { markerAt } from "./pre-send-recovery";
import { releasePath, type ReleaseTarget, type Selection } from "./release-decision";

export function recordedRequest(value: unknown, { spec, phase }: ReleaseTarget): value is LaneRequest {
  if (!isRecord(value) || !isRecord(value.expected) || value.spec !== spec || value.phase !== phase
    || typeof value.defaultBranch !== "string" || typeof value.group !== "string"
    || typeof value.recordHead !== "string" || !fullCommit(value.recordHead)
    || (value.docs !== "main" && value.docs !== "branch")) return false;
  const { local, remote } = value.expected;
  if (!isRecord(local) || !isRecord(remote) || !isRecord(remote.document) || typeof remote.sha !== "string") return false;
  const mirror = decodeClaimRecord(local.record);
  const source = decodeRemoteClaimDocument(JSON.stringify(remote.document.record), remote.sha);
  return mirror.ok && source.ok && isDeepStrictEqual(mirror.value, local) && isDeepStrictEqual(source.value, remote)
    && [mirror.value, source.value.document].every(({ claim }) => claim.spec === spec && claim.phase === phase);
}

export async function laneRelease(target: ReleaseTarget, readers: LaneReaders): Promise<Selection | undefined> {
  const { reply, spec, phase } = target;
  const actor = await laneActor(reply ? "reply" : "question", spec, "release " + spec + " " + phase,
    readers, common => releasePath(common, target));
  if (!actor) return;
  const { bound: { git, common, cwd, active, pin }, attempt: file, ownership: deps } = actor;
  const content = readEntry(file);
  const row = parseJson(content ?? "");
  if (!content || !isRecord(row) || typeof row.approval !== "string" || !isRecord(row.prepared)
    || !recordedRequest(row.prepared.request, target)) return;
  const request = row.prepared.request;
  const { expected, recordHead, head, docs, defaultBranch, group } = request;
  const branch = expected.local?.claim.branch;
  if (head !== pin.head || expected.originKey !== pin.originKey || !branch || pin.branch !== "refs/heads/" + branch
    || [active.selectionId, active.originalTurn].includes(row.approval)) return;
  const writer = { ...actor, request };
  const local = await preparation(writer, readers.lane.entryTurn);
  if (!local || local.review.branch !== branch) return;
  const attempt = laneAttempt(git, branch, local.prepared, publicationDecision(writer, local));
  const tips = await attempt?.confirm();
  const identity = markerAt(file, 1048576n);
  if (!tips || !attempt || !identity || !isDeepStrictEqual(local.prepared.request, request)) return;
  const lane = { group, specBranch: local.review.specBranch };
  const plan = { kind: "joined", recordHead } as const;
  const proof = { request: { spec, phase, expected, head, docs, defaultBranch, plan, note: null }, main: tips.main, board: recordHead, lane };
  const intact = () => local.unchanged() && attempt.current() && actor.bound.current()
    && readEntry(file) === content && isDeepStrictEqual(markerAt(file, 1048576n), identity);
  const current = async () => isDeepStrictEqual(await attempt.confirm(), tips) && intact();
  return { cwd, common, deps, proof, active, anchor: row.approval, executionPath: active.executionPath,
    publication: hash([local.pin, identity, content]), current, intact };
}
