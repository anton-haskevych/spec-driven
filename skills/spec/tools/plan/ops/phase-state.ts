import { allTasksDone, countTasks } from "../../core/phase-entry";
import { noteBody } from "../../core/handoff-note";
import type { ParkEntry } from "../../core/park";
import { sameActor, type SessionActor } from "../../sessions/session-doc";
import type { Handoff, PhaseDoc } from "../docs/phase-doc";
import { LIVE_LAYOUT } from "../../record/layout";
import type { JoinedPlan } from "../state-source";
import type { Edit, PhaseStateChange } from "./change";
import { noteDigest, type BasedOn } from "./note-baseline";

export interface DeployedIntent {
  spec: string;
  phase: string;
  day: string;
}

export interface ParkIntent {
  spec: string;
  phase: string;
  question: string;
  recommend?: string;
  at: string;
}

export interface UnparkIntent {
  spec: string;
  phase: string;
  answer: string;
  at: string;
}

// `note` absent clears it.
export interface NoteIntent {
  spec: string;
  phase: string;
  note?: string;
  at: string;
  by: string;
  // Absent: a version before 2.109 saved it.
  basedOn?: BasedOn;
}

export function deployedEdit(intent: DeployedIntent): (phase: PhaseDoc, plan: JoinedPlan) => Edit<PhaseStateChange> {
  return (phase, plan) => {
    if (plan.spec.layout >= LIVE_LAYOUT && !phase.deployed) return { refused: "this older deployment lacks release coverage", final: true };
    if (!allTasksDone(countTasks(phase.tasks))) return { refused: `Phase ${phase.id} is not ticked; only a finished phase can be deployed` };
    if (phase.deployed) return { unchanged: `Phase ${phase.id} is already marked deployed` };
    return { phase: { ...phase, deployed: intent.day }, line: `Phase ${phase.id} marked deployed ${intent.day}` };
  };
}

export function parkEdit(intent: ParkIntent): (phase: PhaseDoc) => Edit<PhaseStateChange> {
  return (phase) => {
    if (phase.deployed || allTasksDone(countTasks(phase.tasks))) return { refused: `Phase ${phase.id} is done; nothing to park` };
    const open = openRecordPark(phase);
    if (open) return { refused: `Phase ${phase.id} is already parked on "${open.question}"; ask both in one question` };
    const park: ParkEntry = { parkedAt: intent.at, question: oneLine(intent.question), ...(intent.recommend?.trim() ? { recommend: oneLine(intent.recommend) } : {}) };
    const advice = park.recommend ? ` · recommend: ${park.recommend}` : "";
    return { phase: { ...phase, parks: [...(phase.parks ?? []), park] }, line: `parked Phase ${phase.id} on the board: "${park.question}"${advice}\nHand off; the board shows the question.` };
  };
}

export function unparkEdit(intent: UnparkIntent): (phase: PhaseDoc) => Edit<PhaseStateChange> {
  return (phase) => {
    const parks = phase.parks ?? [];
    const open = parks.findIndex((park) => park.answer === undefined);
    if (open === -1) return { refused: `Phase ${phase.id} is not parked` };
    const answer = oneLine(intent.answer);
    const answered = parks.map((park, index) => (index === open ? { ...park, answer: { at: intent.at, text: answer } } : park));
    return { phase: { ...phase, parks: answered }, line: `answered Phase ${phase.id}: "${answer}"` };
  };
}

type NoteEdit = (phase: PhaseDoc) => Edit<PhaseStateChange>;
type Standing = (phase: PhaseDoc) => { refused: string; final?: true } | undefined;

export const noteEdit = (intent: NoteIntent, actor?: SessionActor): NoteEdit => editNote(intent, actor, (phase) => {
  if (intent.basedOn) return intent.basedOn.note === noteDigest(phase.handoff) ? undefined : { refused: noteChanged(phase.id), final: true };
  // Nobody knows which note such an edit was made on. Only its own author's is surely not somebody else's.
  return newerNote(intent, phase) ?? (phase.handoff && isOwn(phase.handoff, intent, actor) ? undefined : { refused: `an older version saved it, and nobody can tell whether Phase ${phase.id}'s note changed since`, final: true });
});

// As versions before 2.109 wrote it, to find in the board's history what they wrote. Never to write now.
export const noteEditOfOldVersions = (intent: NoteIntent, actor?: SessionActor): NoteEdit => editNote(intent, actor, (phase) => newerNote(intent, phase));

export const noteChanged = (phase: string): string => `Phase ${phase}'s note changed. The newer note stays`;

const newerNote = ({ at }: NoteIntent, { id, handoff }: PhaseDoc): { refused: string; final: true } | undefined =>
  handoff && Date.parse(handoff.at) > Date.parse(at) ? { refused: `Phase ${id} already has a newer hand-off note`, final: true } : undefined;

const isOwn = (note: Handoff, { by }: NoteIntent, actor: SessionActor | undefined): boolean =>
  actor && note.actor ? sameActor(note.actor, actor) : !actor && !note.actor && note.by === by;

export const matchesNoteAuthor = (by: unknown, actor?: SessionActor) => !actor || actor.ref.id === by;

function editNote(intent: NoteIntent, actor: SessionActor | undefined, standing: Standing): NoteEdit {
  return (phase) => {
    if (!matchesNoteAuthor(intent.by, actor)) return { refused: `Phase ${phase.id} has conflicting writer details. Nothing was sent for this change`, final: true };
    const note = intent.note === undefined ? "" : noteBody(intent.note), previous = phase.handoff;
    if (note === "" && !previous) return { unchanged: `note: phase ${phase.id} has no hand-off note` };
    if (previous?.note === note && (!actor || (previous.actor && sameActor(previous.actor, actor))))
      return { unchanged: `note: phase ${phase.id} already has this hand-off note` };
    const refusal = standing(phase);
    if (refusal) return refusal;
    if (note === "") {
      const { handoff: _cleared, ...rest } = phase;
      return { phase: rest, line: `note: phase ${phase.id} · hand-off note cleared` };
    }
    const lines = note.trimEnd().split("\n").length;
    const handoff = { at: intent.at, by: intent.by, note, ...(actor && { actor }) };
    return { phase: { ...phase, handoff }, line: `note: phase ${phase.id} · hand-off note (${lines} ${lines === 1 ? "line" : "lines"})` };
  };
}

export function openRecordPark(phase: PhaseDoc): ParkEntry | undefined {
  return phase.parks?.find((park) => park.answer === undefined);
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
