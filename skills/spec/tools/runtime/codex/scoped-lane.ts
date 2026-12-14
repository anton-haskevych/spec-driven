import { isDeepStrictEqual } from "node:util";
import { keep } from "../../commands/release-check";
import { preparePublication } from "../../publish/managed-handoff";
import { prepareManagedLane, sendManagedLane, type LaneRequest } from "../../publish/managed-lane";
import { laneAttempt } from "../../publish/managed-lane-attempt";
import { followsRejection } from "../../publish/managed-lane-git";
import { laneActor, laneTarget, hash, type LaneReaders } from "./lane-request";
import { laneIdentity, pendingCleanup, readPreparation, savePreparation, scopedDecision,
  type Actor, type Receipt, type Round } from "./lane-receipt";
import { readEntry } from "./managed-entry-intent";
import { markerAt } from "./pre-send-recovery";
import { releasePath, type Selection } from "./release-decision";
import { closeSelection } from "./scoped-release";

function session(actor: Actor, readers: LaneReaders, spec: string) {
  const id = laneIdentity(actor, readers);
  const { active } = actor.bound;
  const intact = () => laneIdentity(actor, readers) === id && active.matchesRequest("publish-lane " + spec)
    && actor.bound.current();
  const current = async () => intact() && await actor.verified() && intact();
  return { actor, readers, spec, id, intact, current };
}
type Session = ReturnType<typeof session>;

async function bind(spec: string, readers: LaneReaders) {
  const actor = await laneActor("question", spec, "publish-lane " + spec, readers, pendingCleanup);
  if (actor) return session(actor, readers, spec);
}

function roundFor(s: Session) {
  const file = s.actor.attempt;
  const first = readPreparation(file, s.id, s.spec);
  if (readEntry(file + ".rejected") !== undefined) {
    if (!first?.rejection() || !first.intact()) return;
    return { file: file + ".retry", prior: first };
  }
  if (["", ".scope", ".sending", ".released"].some(suffix => readEntry(file + ".retry" + suffix) !== undefined)) return;
  return { file };
}

function valid(s: Session, round: Round, receipt: Receipt) {
  const { prior, file } = round;
  const rejection = prior?.rejection();
  return (!prior || (!!rejection && prior.intact() && followsRejection(s.actor.bound.git, prior.review, receipt.review)))
    && readPreparation(file, s.id, s.spec, rejection)?.pin === receipt.pin && receipt.intact()
    && readEntry(file + ".rejected") === undefined && s.intact();
}

async function prepare(s: Session, round: Round, saved?: Receipt) {
  const { actor, spec, id } = s;
  const { file, prior } = round;
  const target = await laneTarget(actor.bound, spec, actor.ownership);
  if (!target || readEntry(releasePath(actor.bound.common, target)) !== undefined) return keep;
  const request = { ...target, mergeDate: saved?.request.mergeDate ?? new Date().toISOString() };
  if (saved && (!valid(s, round, saved) || !isDeepStrictEqual(request, saved.request))) return keep;
  if (prior && !isDeepStrictEqual(target, withoutDate(prior.prepared.request))) return keep;
  return prepareManagedLane(actor.bound.cwd, request, actor.ownership, async review => {
    if (!await s.current() || readEntry(file) !== undefined || readEntry(file + ".sending") !== undefined
      || (prior && (!prior.intact() || !prior.rejection() || !followsRejection(actor.bound.git, prior.review, review)))) return false;
    return savePreparation(round, id, request, review);
  });
}

function withoutDate({ mergeDate, ...request }: LaneRequest) {
  return request;
}

function proofOf(receipt: Receipt, main: string) {
  const { spec, phase, expected, head, docs, defaultBranch, recordHead, group } = receipt.prepared.request;
  const plan = { kind: "joined", recordHead } as const;
  const lane = { group, specBranch: receipt.review.specBranch };
  return { request: { spec, phase, expected, head, docs, defaultBranch, plan, note: null }, main, board: recordHead, lane };
}

async function close(s: Session, round: Round, receipt: Receipt) {
  const { actor, id } = s;
  const { cwd, common, git, active } = actor.bound;
  const { file, prepared, review } = receipt;
  const decision = scopedDecision(receipt, s.current, !!round.prior);
  const attempt = laneAttempt(git, review.branch, prepared, decision);
  const tips = await attempt?.confirm();
  const marker = markerAt(file, 1048576n);
  if (!tips || !attempt || !marker || !valid(s, round, receipt)) return keep;
  const proof = proofOf(receipt, tips.main);
  const intact = () => attempt.current() && valid(s, round, receipt) && isDeepStrictEqual(markerAt(file, 1048576n), marker);
  const selected: Selection = { cwd, common, active, deps: actor.ownership, proof, anchor: id, executionPath: active.executionPath,
    publication: hash([receipt.pin, marker, readEntry(file)]), intact,
    current: async () => isDeepStrictEqual(await attempt.confirm(), tips) && intact() };
  return closeSelection(selected, file, readEntry(releasePath(common, proof.request)) !== undefined);
}

async function finish(s: Session, round: Round, receipt: Receipt) {
  const { actor, readers } = s;
  const { ownership, bound } = actor;
  const { prepared, file } = receipt;
  const { request } = prepared;
  const intact = () => valid(s, round, receipt) && bound.pin.head === request.head;
  if (!intact()) return keep;
  if (readEntry(releasePath(bound.common, request)) !== undefined) return close(s, round, receipt);
  if (readEntry(file + ".released") !== undefined ||
    (readEntry(file + ".sending") !== undefined && readEntry(file) === undefined)) return keep;
  const target = await laneTarget(bound, s.spec, ownership);
  if (!isDeepStrictEqual(target, withoutDate(request))) return keep;
  const current = async () => intact() && await s.current() && intact();
  const decision = scopedDecision(receipt, current, !!round.prior);
  const sent = await sendManagedLane(bound.cwd, prepared, {
    ...ownership, decision, commands: readers.lane.commands, preparePublication,
    verifyWriter: verify => intact() ? ownership.verifyWriter(verify) : keep,
  });
  if (!sent.ok) return sent;
  if (sent.value.kind === "question") return keep;
  const fresh = await bind(s.spec, readers);
  return fresh?.id === s.id ? close(fresh, round, receipt) : keep;
}

async function runRound(s: Session, round: Round) {
  const { prior, file } = round;
  const saved = readPreparation(file, s.id, s.spec, prior?.rejection());
  if (saved && saved.review.candidate === s.actor.bound.pin.head) return finish(s, round, saved);
  if (readEntry(file) !== undefined || readEntry(file + ".sending") !== undefined
    || (!saved && readEntry(file + ".scope") !== undefined)) return keep;
  const result = await prepare(s, round, saved);
  if (!result.ok) return result;
  const fresh = await bind(s.spec, s.readers);
  const receipt = readPreparation(file, s.id, s.spec, prior?.rejection());
  if (!receipt || fresh?.id !== s.id || !isDeepStrictEqual(receipt.prepared, result.value)) return keep;
  return finish(fresh, round, receipt);
}

export async function finishLane(spec: string, readers: LaneReaders) {
  const s = await bind(spec, readers);
  const round = s && roundFor(s);
  if (!s || !round) return keep;
  const result = await runRound(s, round);
  if (result.ok || round.prior || readEntry(round.file + ".rejected") === undefined) return result;
  const fresh = await bind(spec, readers);
  const retry = fresh?.id === s.id && roundFor(fresh);
  return fresh && retry && retry.prior ? runRound(fresh, retry) : keep;
}
