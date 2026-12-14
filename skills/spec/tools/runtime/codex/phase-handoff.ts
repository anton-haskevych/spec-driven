import { isDeepStrictEqual } from "node:util";
import { publicationIntent } from "../../commands/handoff-intent";
import { noteBody } from "../../core/handoff-note";
import { bindHandoff, scopedHandoff, type PhaseHandoff } from "./handoff-binding";
import type { RestartCatalogs } from "./installed-restart";
import { commitFileNote } from "./scoped-file-note";
import { closeScoped } from "./scoped-release";
import { pendingSpecDocs } from "../../publish/snapshot";
import { withManagedEdit, fileHandoffNote } from "../managed-edit";
import { fileProgress } from "./file-progress";
import { handoffConflict } from "./handoff-conflict";
import { readEntry } from "./managed-entry-intent";
import type { ManagedInvocation } from "./managed-invocation";
import type { PhaseBinding } from "./phase-binding";
import { runPhaseNote, type PhaseNoteWriter } from "./phase-note";
import { reconcileNote } from "./phase-note-reconcile";
import { publishPhase } from "./phase-publication";

type Step = Extract<ManagedInvocation, { action: "note" | "handoff" | "confirm-handoff" }>;
const blocked = { ok: false, status: "blocked", reason: "Verify the original handoff, saved note and exact decision." } as const;
const uncertain = { ok: false, status: "reconcile", reason: "Keep the claim and verify this handoff before continuing." } as const;

async function saveLocal(s: PhaseHandoff, note: string) {
  const { git, cwd, target, file, entry, deps, op } = s;
  if (s.plan.kind !== "files") return blocked;
  const progress = fileProgress(git, cwd, target, file, entry.receipt);
  if (!progress) return blocked;
  const result = await withManagedEdit(cwd, op, progress.authorize(entry.proof), deps,
    () => s.unchanged() && readEntry(s.marker) === undefined && progress.valid(), fileHandoffNote(note),
    phase => progress.complete && phase.pointer === progress.pointer && progress.valid());
  return result.ok ? { ok: true, value: { kind: "note-saved", message: "Commit the phase note separately before publication." } } as const : uncertain;
}

async function saveJoined(s: PhaseHandoff, note: string, reply: boolean) {
  const { cwd, target, head, generation, entry, port, plan, deps } = s;
  if (plan.kind !== "joined") return blocked;
  const unchanged = () => s.unchanged() && readEntry(s.marker) === undefined;
  const writer: PhaseNoteWriter = {
    cwd, target, head, generation, entry, binding: [port.binding, port.originalTurn, ...s.binding], recordHead: plan.recordHead,
    deps: { ...deps, env: s.env, now: () => new Date() }, unchanged, current: async () => await s.current() && unchanged(),
    matchesQuestion: q => port.matchesQuestion(q), matchesAnswer: a => port.matchesAnswer(a),
  };
  const pending = await reconcileNote(s, writer, note, reply);
  if (pending) return pending;
  const result = await runPhaseNote(writer, note, s.scoped ? s : reply ? "reply" : "question");
  if (!result.ok) return result;
  if (result.value.kind === "question")
    return { ok: true, value: { kind: "note-question", plan: "joined", question: result.value.question } } as const;
  return { ok: true, value: { kind: "note-saved", message: "Verified the shared note. Request publication separately." } } as const;
}

export async function phaseHandoff(step: Step, port: PhaseBinding) {
  if (step.action === "handoff" && step.note !== undefined) return completeHandoff(step, { observed: port });
  const reply = step.action === "confirm-handoff";
  if (reply !== (port.selectionId !== port.originalTurn) || port.replyTo !== (reply ? port.originalTurn : undefined)
    || !port.matchesRequest("handoff " + step.spec + " " + step.phase)) return blocked;
  if (step.action !== "note" && step.resolution !== undefined) return handoffConflict(step, port);
  const state = await bindHandoff(step, port);
  if (!state) return blocked;
  if (step.action === "note") return saveLocal(state, step.note);
  if (step.note !== undefined) return saveJoined(state, step.note, reply);
  if (state.before === undefined) {
    const observed = await state.deps.read();
    if (!observed.ok) return uncertain;
    const pending = pendingSpecDocs(state.git, observed.value.base.sha);
    if (!pending.ok || pending.value.deleted.length) return uncertain;
    if (pending.value.publish.length === 1 && pending.value.publish[0] !== state.path) return handoffConflict(step, port);
  }
  return publishPhase(state, reply);
}

export async function completeHandoff(step: Step, source: { observed?: PhaseBinding; catalogs?: RestartCatalogs }) {
  const { note } = step;
  if (!note || step.action !== "handoff" || noteBody(note) !== note) return blocked;
  let state = await scopedHandoff(step, source);
  if (!state) return blocked;
  if (state.before !== undefined) {
    const prior = publicationIntent(state.cwd, { ...state.target, generation: state.generation }, state.deps);
    if (!prior?.request.note || noteBody(prior.request.note) !== note) return uncertain;
  } else {
    if (state.recoveringRelease) return uncertain;
    if (state.plan.kind === "joined") {
      const saved = await saveJoined(state, note, false);
      if (!saved.ok || saved.value.kind !== "note-saved") return uncertain;
      if ("reconciled" in saved.value) {
        // The guarded reader still pins the queued writer that reconciliation just removed.
        const next = await scopedHandoff(step, source);
        if (!next || next.before !== undefined || next.recoveringRelease || !await state.current()
          || !isDeepStrictEqual(next.binding, state.binding) || next.port.binding !== state.port.binding
          || next.port.selectionId !== state.port.selectionId) return uncertain;
        state = next;
      }
    } else {
      state = await commitFileNote(state, note);
      if (!state) return uncertain;
    }
  }
  if (!state.recoveringRelease) {
    const sent = await publishPhase(state, false);
    if (!sent.ok) return sent;
    if (sent.value.kind !== "published") return uncertain;
  }
  const closed = await closeScoped(state);
  return closed.ok ? closed : uncertain;
}
