import { phaseInFlightFile, readInFlight, type InFlightNote } from "../core/in-flight";
import type { ReadSpecFile } from "../core/spec-docs";
import { NOTES_LAYOUT } from "../record/layout";
import { withAnswer, withPark, type ParkEntry } from "../core/park";
import { questionsOn } from "../questions/on-phase";
import type { QuestionDoc } from "../questions/question-doc";
import { isOverseers, overseersWords } from "../questions/who";
import type { JoinedPlan } from "./state-source";
import { phaseDocPath } from "./kinds";

// A joined spec's notes. From layout 3 a phase's hand-off note is its record document's, whatever an
// in-flight file in this tree says; before that, the files. PR-group and legacy notes stay files.
export function joinedNotes(read: ReadSpecFile, phases: readonly { id: string; edges: { pr?: string } }[], plan: JoinedPlan): InFlightNote[] {
  const files = readInFlight(read, phases);
  if (plan.spec.layout < NOTES_LAYOUT) return withRecordQuestions(files, plan);
  const phaseFiles = new Set(plan.phases.map((phase) => phaseInFlightFile(phase.id)));
  return withRecordQuestions([...files.filter((note) => !phaseFiles.has(note.file)), ...recordNotes(plan)], plan);
}

function recordNotes(plan: JoinedPlan): InFlightNote[] {
  return plan.phases.flatMap((phase) => {
    if (!phase.handoff) return [];
    const record = { path: phaseDocPath(plan.spec.name, phase.id), base: "record" as const };
    return [{ file: phaseInFlightFile(phase.id), text: phase.handoff.note, record }];
  });
}

// A joined spec's waiting questions read as each phase's `## Needs you` entries, after any its in-flight
// file holds, so every reader of parks (board, packs, crew) sees them unchanged: parks left on the phase
// document first, then its question documents.
export function withRecordQuestions(notes: readonly InFlightNote[], plan: JoinedPlan): InFlightNote[] {
  const merged = [...notes];
  for (const phase of plan.phases) {
    const questions = questionsOn(plan, phase.id);
    const entries = [...(phase.parks ?? []), ...questions.map(parkOfQuestion)];
    if (entries.length === 0) continue;
    const file = phaseInFlightFile(phase.id);
    const at = merged.findIndex((note) => note.file === file);
    const text = entries.reduce((note: string | undefined, entry) => entryText(note, phase.id, entry), merged[at]?.text);
    if (text === undefined) continue;
    const record: InFlightNote["record"] = {
      path: phaseDocPath(plan.spec.name, phase.id),
      base: merged[at]?.record?.base ?? (at === -1 ? "none" : "file"),
      parks: !!phase.parks?.length,
      questions: questions.length > 0,
    };
    const note = { file, text, record };
    if (at === -1) merged.push(note);
    else merged[at] = note;
  }
  return merged;
}

function parkOfQuestion(doc: QuestionDoc): ParkEntry {
  return {
    parkedAt: doc.askedAt,
    question: doc.question,
    ...(doc.recommend ? { recommend: doc.recommend } : {}),
    ...(doc.answer ? { answer: { at: doc.answer.at, text: isOverseers(doc.answer.by) ? overseersWords(doc.answer.text) : doc.answer.text } } : {}),
  };
}

function entryText(note: string | undefined, phaseId: string, entry: ParkEntry): string {
  const { answer, ...asked } = entry;
  const parked = withPark(note, phaseId, asked);
  return answer ? (withAnswer(parked, answer.text, answer.at) ?? parked) : parked;
}
