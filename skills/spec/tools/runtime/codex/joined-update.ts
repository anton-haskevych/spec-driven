import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { isGateItem } from "../../core/gate";
import type { Git } from "../../core/git";
import { allTasksDone, countTasks } from "../../core/phase-entry";
import { checkEvidence } from "../../phases/tick";
import type { Task } from "../../plan/docs/phase-doc";
import { phaseDocPath, questionsFolder } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { approvalEvidence } from "../../questions/gate";
import { openQuestionOn } from "../../questions/on-phase";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { pickupPhase, taskApproval, verifiedTick } from "../task-progress";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { verifyWriter } from "../writer-contract";
import type { originalProof } from "./entry-recovery";
import type { InstalledSelection } from "./installed-selection";
import type { nativeEntry } from "./native-execute-entry";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { runPairedBoard } from "./paired-board";
import { heldPhaseNote } from "./phase-note";
import { publishedJoinedCode } from "./shared-handoff-scope";
import type { WriterPair } from "./writer-pair";

interface Pickup {
  target: PickupTarget;
  plan: NonNullable<ReturnType<typeof nativeEntry>>["plan"];
  captured: {
    originalTurn: string;
    selectionId: string;
  };
}

export interface JoinedUpdate extends Pickup, Pick<BoardScope, "common" | "holder"> {
  base: { cwd: string; generation: string; target: PickupTarget; executionPath: string };
  selection: WriterPair & { selectionId: string };
  git: Git;
  input: InstalledSelection;
  entry: NonNullable<ReturnType<typeof originalProof>>;
  current(): Promise<boolean>;
  dispatch: PairedBoardDeps;
  deps: Pick<ManagedBoardDeps, "own" | "runner" | "installations" | "inspectCandidate">
    & Required<Pick<ManagedBoardDeps, "holder" | "read">> & { now(): string };
}

export interface UpdateRequest {
  action: "update";
  spec: string;
  phase: string;
  task: string;
  evidence?: string;
}
export type UpdateOutcome =
  | { kind: "updated"; plan: "files"; task: string; evidence: string; message: string }
  | { kind: "updated"; plan: "joined"; task: string; evidence: string; message: string; complete: boolean;
      progress: ReturnType<typeof taskProgress> & { spec: string; phase: string; planVersion: number; board: string } };
export type Response = { ok: true; value: UpdateOutcome } | { ok: false; status: "blocked" | "reconcile"; reason: string };
export const stale = { ok: false, status: "blocked", reason: "Verify the original pickup, exact open task and evidence for the held phase." } as const;
export const uncertain = { ok: false, status: "reconcile", reason: "Preserve the claim and verify the task and pending board changes before retrying." } as const;

function taskProgress(tasks: readonly Task[]) {
  const counts = countTasks(tasks);
  return { checked: counts.checked, total: tasks.length, complete: allTasksDone(counts),
    remaining: tasks.filter(t => !t.done).map(t => t.id) };
}

async function inspectTick(state: JoinedUpdate, request: UpdateRequest) {
  const { deps, base, holder, selection, common, git, entry, target, current } = state;
  const { cwd, generation, target: { head } } = base;
  const { own } = selection;
  const { spec, phase, task, evidence } = request;
  if (state.plan.kind !== "joined" || entry.receipt.registration.kind !== "registered") return stale;
  const fresh = await deps.read();
  if (!fresh.ok || fresh.value.plans.pending) return stale;
  const { record } = fresh.value.plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return stale;
  const { view } = record;
  const board = record.view.tip.sha;
  const version = view.version(phaseDocPath(spec, phase));
  const plan = readWritablePlan(view, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const item = row?.tasks.find(t => t.id === task);
  const records = gitRecordPort(git);
  const initial = records && openRecordView(records, { kind: "at", sha: state.plan.recordHead });
  const pickup = initial?.ok ? readWritablePlan(initial.value, spec) : undefined;
  const before = plan && row && pickupPhase(pickup, plan, row, { actor: { ref: own, host: holder.host }, cwd })?.handoff;
  if (!version || !plan || plan.spec.layout < NOTES_LAYOUT || !row || !item || item.done
    || row.deployed || row.parks?.length || openQuestionOn(plan, phase)
    || view.paths().filter(path => path.startsWith(questionsFolder(spec))).length !== (plan.questions?.length ?? 0)
    || plan.phases.flatMap(p => p.tasks).filter(t => t.id === task).length !== 1
    || !before || !editRefs(git, fresh.value, target, head)
    || !editCheckout(git, cwd, target, head, fresh.value, holder)
    || !editRegistration(git, cwd, target, own, holder, entry.receipt.registration, view)) return stale;
  const gate = item.gate || isGateItem(item.text);
  const approval = gate && taskApproval(view, plan, phase, task);
  if (gate && (!approval || evidence !== undefined)) return stale;
  if (!gate && checkEvidence(row, item.text, evidence)) return stale;
  if (!gate && row.code && head !== target.head && !publishedJoinedCode(git, target, head)) return stale;
  const shown = approval ? approvalEvidence(approval) : row.code
    ? head + " on origin/" + target.branch + (evidence ? " · " + evidence : "") : evidence;
  if (!shown) return stale;
  const held = await withWorkspaceLease(cwd, deps.runner, async verifyLease => {
    if (!await current()) return stale;
    return previewClaim(cwd, { action: "release", spec, phase }, { ...deps,
      verifyLease: () => verifyWriter({ ...deps, projectDir: cwd, verifyLease }, generation) });
  });
  if (!held.ok || !entry.proof.matchesClaim(held.value)) return stale;
  const noteScope = { git, common, cwd, target, own, holder, generation, entry, expected: held.value, head };
  const noteCurrent = () => heldPhaseNote(noteScope, view, before);
  if (!noteCurrent()) return stale;
  const operation = { action: "tick", spec, phase, expected: held.value, phaseVersion: version, generation, task,
    ...(evidence && { evidence }) } as const;
  const expectedProgress = taskProgress(row.tasks.map(t => t.id === task ? { ...t, done: true } : t));
  return { ok: true, value: { board, operation, noteCurrent, expectedProgress, item, shown, plan, records, row, view } } as const;
}

function preserveNote(dispatch: PairedBoardDeps, noteCurrent: () => boolean): PairedBoardDeps {
  return { ...dispatch, async readers(...args) {
    const result = await dispatch.readers(...args);
    if (!result.ok) return result;
    const native = result.value;
    return { ok: true, value: { ...native,
      async read() {
        const board = await native.read();
        return board.ok && noteCurrent() ? board : stale;
      },
      async refreshSessions() {
        const snapshot = await native.refreshSessions();
        return snapshot.ok && noteCurrent() ? snapshot : stale;
      },
    } };
  } };
}

export async function joinedUpdate(state: JoinedUpdate, input: UpdateRequest): Promise<Response> {
  const request = structuredClone(input);
  const { selection, common, holder, base, entry, current, git, target, captured, dispatch } = state;
  const { cwd, executionPath, target: { head } } = base;
  const { own } = selection;
  const { spec, phase, task } = request;
  if (request.action !== "update" || !captured.originalTurn.trim() || !captured.selectionId.trim()
    || selection.cwd !== cwd || selection.runtime !== "codex" || !isDeepStrictEqual(holder, state.deps.holder)
    || !entry.current() || selection.selectionId !== captured.selectionId || own.source.runtime !== "codex"
    || spec !== target.spec || phase !== target.phase || !isDeepStrictEqual(own, state.deps.own)) return stale;
  const checked = await inspectTick(state, request);
  if (!checked.ok) return stale;
  const { board, operation, noteCurrent, expectedProgress, item, shown, plan, records, row, view } = checked.value;
  const expected = { ...selection, common, holder, executionPath, operation };
  const sent = await runPairedBoard(state.input, operation, async scope =>
    isDeepStrictEqual(scope, expected) && await current() && noteCurrent() ? { ok: true, value: true } : stale,
  preserveNote(dispatch, noteCurrent), { head, board, ...(row.code && !item.gate && !isGateItem(item.text) && { published: head }) });
  const actor = { ref: own, host: holder.host };
  if (!sent.ok || sent.value.kind !== "landed" || !isDeepStrictEqual(sent.attemptedBy, actor) || !records) return uncertain;
  const tip = records.fetchTip();
  if (tip.kind !== "at" || tip.sha !== sent.value.sha) return uncertain;
  const after = openRecordView(records, tip);
  if (!after.ok || !editRegistration(git, cwd, target, own, holder, entry.receipt.registration, after.value)) return uncertain;
  const updated = verifiedTick(view, after.value, request, { actor, cwd, evidence: shown });
  if (!updated || !await current()) return uncertain;
  const result = taskProgress(updated.tasks);
  if (!isDeepStrictEqual(result, expectedProgress)) return uncertain;
  const progress = { ...result, spec, phase, planVersion: plan.spec.planVersion, board: tip.sha };
  const next = progress.complete ? "All tasks checked. Review phase closure separately."
    : "Remaining tasks " + progress.remaining.map(id => JSON.stringify(id)).join(", ") + ".";
  const message = "Verified " + spec + " phase " + phase + " on the shared board. " + progress.checked + " of " + progress.total
    + " tasks complete. " + next + " The claim and handoff note remain in place.";
  return { ok: true, value: { kind: "updated", plan: "joined", task, evidence: shown, complete: progress.complete, progress, message } };
}
