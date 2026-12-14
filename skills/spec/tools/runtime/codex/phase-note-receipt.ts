import { lstatSync, readdirSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import type { Reservation } from "../../claims/managed";
import { matchingMirror } from "../../claims/managed-owner";
import type { Holder } from "../../claims/remote-payload";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { isOffered } from "../../core/people";
import { readPhaseDoc, type Handoff } from "../../plan/docs/phase-doc";
import { registeredHandoffNote } from "../../plan/joined-handoff-note";
import { phaseDocPath, specDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { isPlainObject, parseDoc } from "../../record/document";
import { outboxDir } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { reconcileAttempt, validAttempt, type Attempt } from "../../record/replay";
import { openRecordView, type RecordView } from "../../record/view";
import { readSessionDoc, sessionDocPath } from "../../sessions/session-doc";
import { sameSession } from "../identity";
import { editRegistration } from "../managed-edit-checks";
import type { SessionRef } from "../sessions";
import type { originalProof } from "./entry-recovery";
import { readEntry } from "./managed-entry-intent";
import { progressIntent, type pendingProgress } from "./paired-board-recovery";
import { originalJoinedPhase } from "./shared-handoff-scope";

export interface NoteScope {
  git: Git;
  common: string;
  cwd: string;
  target: PickupTarget;
  head: string;
  own: SessionRef;
  holder: Holder;
  generation: string;
  entry: NonNullable<ReturnType<typeof originalProof>>;
  expected: Reservation;
}

export type PendingNote = NonNullable<ReturnType<typeof pendingProgress>>;
export type NoteQueue = { note: PendingNote; tick?: never } | { tick: PendingNote; note?: never };

export function ownsPhase({ entry, expected, target, cwd, own, holder }: NoteScope) {
  const { local, remote, originKey } = expected;
  if (!local || !remote || !originKey || !matchingMirror(local, remote, holder)) return false;
  const { claim } = local;
  return holder.host === hostname() && claim.workspace === cwd && claim.spec === target.spec && claim.phase === target.phase
    && claim.branch === target.branch && sameSession(claim.ref, own)
    && entry.current() && entry.proof.matchesClaim(expected);
}

function receiptText(file: string, limit: number) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info?.isFile() && info.nlink === 1 && info.size <= limit) return readEntry(file);
}

function receiptPath(scope: NoteScope, handoff: Handoff) {
  const { generation, entry, common } = scope;
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([generation, entry.receipt, handoff]), "hex");
  return join(common, "spec-driven-phase-note-" + key + ".json");
}

export function retainPhaseNote(scope: NoteScope, attempt: Attempt, note: string) {
  const { git, target: { spec, phase }, own, holder, head } = scope;
  if (!validAttempt(attempt) || attempt.previous || !ownsPhase(scope)) return;
  const blob = git.out(["--no-replace-objects", "cat-file", "blob", attempt.commit + ":" + phaseDocPath(spec, phase)]);
  const handoff = blob.ok && readPhaseDoc(parseDoc(blob.value)).doc?.handoff;
  if (!handoff || handoff.note !== note || handoff.by !== own.id
    || !isDeepStrictEqual(handoff.actor, { ref: own, host: holder.host })) return;
  const file = receiptPath(scope, handoff);
  const text = JSON.stringify({ head, attempt });
  if (!createExclusive(file, text, crypto.randomUUID())) return;
  return () => scope.entry.current() && receiptText(file, 1024) === text;
}

function queueMatches(common: string, pending?: PendingNote) {
  const dir = outboxDir(common);
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return !pending;
  if (!info.isDirectory()) return false;
  const files = readdirSync(dir);
  return pending ? files.length === 1 && join(dir, files[0]!) === pending.file
    && receiptText(pending.file, Buffer.byteLength(pending.text)) === pending.text : files.length === 0;
}

export function retainedNote(scope: NoteScope, handoff: Handoff, pending?: PendingNote) {
  const file = receiptPath(scope, handoff);
  const text = receiptText(file, 1024);
  const saved = parseDoc(text ?? "");
  if (!isPlainObject(saved) || !validAttempt(saved.attempt) || typeof saved.head !== "string"
    || !fullCommit(saved.head) || text !== JSON.stringify({ head: saved.head, attempt: saved.attempt })) return;
  const intact = () => queueMatches(scope.common, pending) && receiptText(file, 1024) === text;
  return { head: saved.head, attempt: saved.attempt, intact };
}

export function registeredNote(scope: NoteScope, view: RecordView) {
  const { git, cwd, target, own, holder, entry } = scope;
  if (!editRegistration(git, cwd, target, own, holder, entry.receipt.registration, view)) return;
  const writer = readSessionDoc(view.doc(sessionDocPath(own))).doc;
  return registeredHandoffNote(view, target.spec, target.phase, writer?.planVersion);
}

export function verifyNoteReceipt(scope: NoteScope, view: RecordView, handoff: Handoff, queue?: NoteQueue) {
  const { git, target, own, holder, entry, expected, generation, cwd } = scope;
  const { spec, phase } = target;
  const { registration } = entry.receipt;
  if (view.tip.kind !== "at" || registration.kind !== "registered" || !ownsPhase(scope)) return;
  const { note, tick } = queue ?? {};
  if (tick && (tick.scope.base !== view.tip.sha || tick.scope.head !== scope.head)) return;
  const saved = note ? { ...note.scope, intact: () => queueMatches(scope.common, note) } : retainedNote(scope, handoff, tick);
  if (!saved || !validAttempt(saved.attempt) || saved.attempt.previous || !saved.intact()) return;
  const { head, attempt } = saved;
  if (note && (note.scope.mode !== "reconcile" || head !== scope.head || attempt.commit !== view.tip.sha)) return;
  const port = gitRecordPort(git);
  const snapshot = port && openRecordView(port, { kind: "at", sha: attempt.commit });
  if (!port || !snapshot?.ok || !isDeepStrictEqual(registeredNote(scope, snapshot.value), handoff)) return;
  const parent = originalJoinedPhase(git, cwd, target, scope, registration, attempt.commit, snapshot.value, handoff, handoff.note);
  if (!parent || (note && note.scope.base !== parent.parent)) return;
  const prior = openRecordView(port, { kind: "at", sha: parent.parent });
  if (!prior.ok || !registeredNote(scope, prior.value)) return;
  const pickup = registration.sha === parent.parent ? prior : openRecordView(port, { kind: "at", sha: registration.sha });
  const path = specDocPath(spec);
  if (!pickup.ok || pickup.value.version(path) !== prior.value.version(path)) return;
  const plan = readWritablePlan(prior.value, spec);
  if (!plan || !isOffered(plan.spec.owner, holder.user)) return;
  const operation = { action: "note", spec, phase, expected, phaseVersion: parent.phaseVersion, generation, note: handoff.note } as const;
  const intent = progressIntent({ own, operation }, head, parent.parent);
  const result = reconcileAttempt(port, view.tip, intent, attempt);
  if (!result || !("unchanged" in result)
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", target.head, head]).ok
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", head, scope.head]).ok) return;
  return { port, snapshot: snapshot.value, savedCommit: attempt.commit, intact: saved.intact };
}
