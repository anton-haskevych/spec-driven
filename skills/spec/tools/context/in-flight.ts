import { phaseInFlightFile, notesForPhase } from "../core/in-flight";
import { prerequisiteRefs } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import { phaseNeeds } from "../ready/ready-set";
import { phasesInRef } from "../graph/relations";
import { join } from "node:path";
import type { InFlightNote } from "../core/in-flight";

export function workerNotes(state: SpecState, phase: PhaseState) {
  const notes = state.inFlight ?? [];
  const selected = new Set(notesForPhase(notes, phase.id, phase.edges.pr));
  const ids = state.phases.map(p => p.id);
  const index = ids.indexOf(phase.id);
  const dependencies = [...prerequisiteRefs(phase.edges, phaseNeeds(state, phase, index)), ...phase.edges.sameFilesAs];
  const files = new Set(dependencies.flatMap(ref => phasesInRef(ref.replace(/^phase\s+/i, ""), ids)).map(phaseInFlightFile));
  for (const note of notes) if (files.has(note.file)) selected.add(note);
  return { selected: [...selected], other: notes.filter(note => !selected.has(note)) };
}

export function wholeNotes(notes: readonly InFlightNote[]): string {
  return notes.filter(hasText).map(note => "#### " + (note.record?.path ?? note.file) + "\n" + note.text).join("\n\n");
}

// Never clip() a note: "Pick up from here" is its last section, the part the next session needs most.
const INLINE_LIMIT = 8000;

export function inFlightBlock(specDir: string, own: readonly InFlightNote[], others: readonly InFlightNote[] = [], inlineRecords = false): string {
  // The bounded worker cannot recover a board note through a separate read.
  // Use the same effective plan, with the assigned phase first and no clipping.
  const inline = inlineRecords ? [...own, ...others.filter(note => note.record)] : own;
  const { whole, tooLarge } = fitWhole(inline.filter(hasText));
  const elsewhere = others.filter(note => hasText(note) && !(inlineRecords && note.record));
  const status = tooLarge.length ? (whole.length ? "Partial" : "Linked") : "Complete";
  const paths = (notes: readonly InFlightNote[]) => notes.map((note) => `- ${recovery(specDir, note)}`);
  return [
    `### In-flight (raw) — ${status}`,
    whole.map((note) => `#### ${inlineRecords && note.record ? note.record.path : note.file}\n${note.text.trim()}`).join("\n\n") || (tooLarge.length ? "" : "(none)"),
    ...(tooLarge.length ? ["\nToo large to show here. Read each in full before acting:", ...paths(tooLarge)] : []),
    ...(elsewhere.length ? ["\nOther phases' pending notes, not this chunk's. Read one only when the work touches that phase:", ...paths(elsewhere)] : []),
  ].filter(Boolean).join("\n");
}

function recovery(specDir: string, { file, record }: InFlightNote): string {
  if (!record) return join(specDir, file);
  const parts = [
    record.base === "file" && join(specDir, file),
    record.base === "record" && "handoff",
    record.parks && "parks",
    record.questions && "questions and answers",
  ].filter(Boolean);
  return `Missing effective content for ${record.path} ${parts.join(" + ")} including queued edits. Stop until recovered.`;
}

function fitWhole(notes: readonly InFlightNote[]): { whole: InFlightNote[]; tooLarge: InFlightNote[] } {
  const whole: InFlightNote[] = [];
  const tooLarge: InFlightNote[] = [];
  let used = 0;
  for (const note of notes) {
    const size = note.text.trim().length;
    if (used + size > INLINE_LIMIT) {
      tooLarge.push(note);
      continue;
    }
    whole.push(note);
    used += size;
  }
  return { whole, tooLarge };
}

function hasText(note: InFlightNote): boolean {
  return note.text.trim() !== "";
}
