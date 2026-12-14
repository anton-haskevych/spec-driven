import type { PhaseHandoff } from "./handoff-binding";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import { managedBoard, sessionBinding, type ManagedBoardDeps } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import { isGateItem } from "../../core/gate";
import { gitAt, gitCommonDir } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { isOffered } from "../../core/people";
import { terminalWord } from "../../launch/request";
import { checkEvidence } from "../../phases/tick";
import { readPhaseDoc, type Handoff } from "../../plan/docs/phase-doc";
import { joinedHandoffNote } from "../../plan/joined-handoff-note";
import { phaseDocPath, specDocPath } from "../../plan/kinds";
import { closeTask } from "../../plan/ops/tick";
import { readWritablePlan } from "../../plan/state-source";
import { isPlainObject } from "../../record/document";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { sessionDocPath } from "../../sessions/session-doc";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { editCheckout, editRefs } from "../managed-edit-checks";
import { trackedProgress } from "./paired-board-recovery";
import { ownsPhase, registeredNote, retainPhaseNote, verifyNoteReceipt, type NoteQueue, type NoteScope, type PendingNote } from "./phase-note-receipt";

function attributedTick(scope: NoteScope, before: RecordView, after: RecordView) {
  const { target: { spec, phase }, own, holder, cwd } = scope;
  const path = phaseDocPath(spec, phase);
  const stamp = sessionDocPath(own);
  if (!isDeepStrictEqual(after.paths(), before.paths())
    || after.paths().some(p => p !== path && p !== stamp && after.version(p) !== before.version(p))) return false;
  const plan = readWritablePlan(before, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const next = readPhaseDoc(after.doc(path)).doc;
  if (!plan || !row || row.code || !next) return false;
  const done = next.tasks.find(t => t.done && row.tasks.some(item => item.id === t.id && !item.done));
  if (!done?.doneAt || !Number.isFinite(Date.parse(done.doneAt)) || !done.evidence
    || plan.phases.flatMap(p => p.tasks).filter(t => t.id === done.id).length !== 1) return false;
  const task = row.tasks.find(t => t.id === done.id);
  if (!task || task.gate || isGateItem(task.text) || checkEvidence(row, task.text, done.evidence)) return false;
  const closed = closeTask(task, { session: own.id, actor: { ref: own, host: holder.host },
    tree: basename(cwd), at: done.doneAt, evidence: done.evidence });
  const tasks = row.tasks.map(t => t === task ? closed : t);
  const previous = before.doc(path);
  return isPlainObject(previous) && isDeepStrictEqual(after.doc(path), { ...previous, tasks });
}

function preservedProgress(scope: NoteScope, port: RecordPort, start: RecordView, end: string) {
  if (start.tip.kind !== "at") return false;
  let parent = start.tip.sha;
  if (parent === end) return true;
  const list = scope.git.out(["--no-replace-objects", "rev-list", "--reverse", "--max-count=101", parent + ".." + end, "--"]);
  if (!list.ok) return false;
  const commits = list.value.split("\n");
  if (commits.length > 100 || commits.at(-1) !== end) return false;
  let before = start;
  for (const sha of commits) {
    if (!fullCommit(sha)) return false;
    const parents = scope.git.out(["--no-replace-objects", "show", "-s", "--format=%P", sha]);
    if (!parents.ok || parents.value !== parent) return false;
    const next = openRecordView(port, { kind: "at", sha });
    if (!next.ok || !registeredNote(scope, next.value) || !attributedTick(scope, before, next.value)) return false;
    parent = sha;
    before = next.value;
  }
  return true;
}

export function recoverPhaseNote(scope: NoteScope, view: RecordView, note: string | null, pending?: PendingNote) {
  return verifiedNote(scope, view, note, pending && { note: pending });
}

function verifiedNote(scope: NoteScope, view: RecordView, note: string | null, queue?: NoteQueue) {
  try {
    if (!note || note !== noteBody(note) || scope.target.docs !== "main" || scope.target.fresh
      || scope.own.source.runtime !== "codex" || !scope.generation || !fullCommit(scope.head)
      || view.tip.kind !== "at" || !fullCommit(view.tip.sha)) return;
    const handoff = registeredNote(scope, view);
    if (!handoff || handoff.note !== note) return;
    const saved = verifyNoteReceipt(scope, view, handoff, queue);
    if (!saved || !preservedProgress(scope, saved.port, saved.snapshot, view.tip.sha)
      || !scope.entry.current() || !saved.intact()) return;
    return { savedCommit: saved.savedCommit, boardTip: view.tip.sha, handoff };
  } catch { return; }
}

export function heldPhaseNote(scope: NoteScope, view: RecordView, original: Handoff, tick?: PendingNote) {
  const current = registeredNote(scope, view);
  return !!current && (isDeepStrictEqual(current, original) || !!verifiedNote(scope, view, current.note, tick && { tick }));
}

export interface PhaseNoteWriter extends Pick<NoteScope, "cwd" | "target" | "generation" | "entry" | "head"> {
  recordHead: string;
  binding: readonly unknown[];
  deps: ManagedBoardDeps & Required<Pick<ManagedBoardDeps, "holder" | "read">>;
  current(): Promise<boolean>;
  unchanged(): boolean;
  matchesQuestion(question: string): boolean;
  matchesAnswer(answer: string): boolean;
}

const blocked = { ok: false, status: "blocked", reason: "Keep the existing note. Verify the original pickup, claim and exact approval." } as const;
const uncertain = { ok: false, status: "reconcile", reason: "Preserve the claim and receipts. Verify the board before any new write." } as const;
const answer = "Yes, save the phase note";

export async function inspectPhaseNote(writer: PhaseNoteWriter, mode?: "reconcile") {
  const { cwd, target, entry, generation, head, deps } = writer;
  const { own, holder, runner, read } = deps;
  const { spec, phase } = target;
  if (own.source.runtime !== "codex" || target.docs !== "main" || target.fresh
    || entry.receipt.registration.kind !== "registered" || !entry.current() || !await writer.current()) return;
  const git = gitAt(cwd, runner);
  const common = gitCommonDir(git);
  if (!common.ok) return;
  const checked = await withWorkspaceLease(cwd, runner, async verifyLease => {
    const session = sessionBinding({ ...deps, projectDir: cwd, verifyLease }, generation, deps);
    if (!session.verifyLease().ok) return blocked;
    const observed = await read();
    if (!observed.ok || observed.value.plans.pending !== (mode === "reconcile" ? 1 : 0)) return blocked;
    const { record } = observed.value.plans;
    if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at"
      || !editRefs(git, observed.value, target, head) || !editCheckout(git, cwd, target, head, observed.value, holder)) return blocked;
    const claim = await previewClaim(cwd, { action: "release", spec, phase }, {
      own, holder, runner, read: async () => observed, now: () => deps.now().toISOString(),
      verifyLease: session.verifyLease,
    });
    if (!claim.ok) return blocked;
    const scope = { git, common: common.value, cwd, target, own, holder, generation, entry, head, expected: claim.value };
    const { view } = record;
    const current = registeredNote(scope, view);
    const plan = readWritablePlan(view, spec);
    if (!current || !plan || !isOffered(plan.spec.owner, holder.user) || !ownsPhase(scope) || !await writer.current()) return blocked;
    return { ok: true, value: { scope, view, current, board: record.view.tip.sha, main: observed.value.base.sha } };
  });
  if (checked.ok) return checked.value;
}

type Inspection = NonNullable<Awaited<ReturnType<typeof inspectPhaseNote>>>;

function proposal(writer: PhaseNoteWriter, observed: Inspection, note: string, scoped: boolean) {
  const { scope, view, current, board, main } = observed;
  const { target: { spec, phase }, expected, generation, git, head } = scope;
  if (!fullCommit(writer.recordHead)) return;
  const port = gitRecordPort(git);
  const { registration } = scope.entry.receipt;
  if (!port || registration.kind !== "registered") return;
  const initial = openRecordView(port, { kind: "at", sha: writer.recordHead });
  const registered = registration.sha === writer.recordHead ? initial : openRecordView(port, { kind: "at", sha: registration.sha });
  const version = view.version(phaseDocPath(spec, phase));
  if (!version || !fullCommit(version) || !initial.ok || !registered.ok
    || registered.value.version(specDocPath(spec)) !== view.version(specDocPath(spec))
    || initial.value.version(specDocPath(spec)) !== view.version(specDocPath(spec))
    || !isDeepStrictEqual(joinedHandoffNote(initial.value, spec, phase), current)) return;
  const operation = { action: "note", spec, phase, expected, phaseVersion: version, generation, note } as const;
  if (scoped) return { operation };
  const pin = JSON.stringify([writer.binding, scope.entry.receipt, head, main, board, operation]);
  const question = [
    "Replace the shared note for " + spec + " phase " + phase + "?",
    "Current note by " + JSON.stringify(current.by) + " " + JSON.stringify(current.note),
    "New note " + JSON.stringify(note),
    "Save only the note and session stamp. Keep the claim and send no code.",
    "Board " + board + " · Note check " + Bun.CryptoHasher.hash("sha256", pin, "hex"),
    "Reply “" + answer + "” to approve.",
  ].join("\n");
  return { operation, question };
}

async function saveNote(writer: PhaseNoteWriter, observed: Inspection, draft: NonNullable<ReturnType<typeof proposal>>) {
  const { scope, board } = observed;
  const { cwd, own, holder, head } = scope;
  const { operation } = draft;
  const seams = trackedProgress({ ...scope, operation }, { head, board }, attempt => {
    if (!writer.unchanged()) return;
    const intact = retainPhaseNote(scope, attempt, operation.note);
    if (intact) return () => writer.unchanged() && intact();
  });
  const result = await managedBoard(cwd, operation, { ...writer.deps, seams });
  if (!result.ok || result.value.kind !== "landed" || !isDeepStrictEqual(result.attemptedBy, { ref: own, host: holder.host })) return uncertain;
  const after = await inspectPhaseNote(writer);
  if (!after || after.board !== result.value.sha) return uncertain;
  const saved = recoverPhaseNote(after.scope, after.view, operation.note);
  return saved?.savedCommit === after.board ? { ok: true, value: { kind: "saved", ...saved } } as const : uncertain;
}

export async function runPhaseNote(writer: PhaseNoteWriter, note: string | null, stage: "question" | "reply" | PhaseHandoff) {
  let attempted = false;
  try {
    if (stage !== "question" && stage !== "reply" && (!stage.scoped || stage.requestedNote !== note
      || stage.entry !== writer.entry || stage.head !== writer.head || !await stage.current())) return blocked;
    if (!note || !note.isWellFormed() || Buffer.byteLength(note) > 65536 || noteBody(note) !== note
      || !terminalWord(note.replace(/[\t\n]/g, " "))) return blocked;
    const observed = await inspectPhaseNote(writer);
    if (!observed) return blocked;
    if (observed.current.note === note) {
      const saved = recoverPhaseNote(observed.scope, observed.view, note);
      return saved ? { ok: true, value: { kind: "recovered", ...saved } } as const : blocked;
    }
    const draft = proposal(writer, observed, note, typeof stage !== "string");
    if (!draft || (typeof stage === "string" && !draft.question)) return blocked;
    if (stage === "question") return { ok: true, value: { kind: "question", question: draft.question! } } as const;
    if (stage === "reply" && (!writer.matchesQuestion(draft.question!) || !writer.matchesAnswer(answer))) return blocked;
    attempted = true;
    return await saveNote(writer, observed, draft);
  } catch { return attempted ? uncertain : blocked; }
}
