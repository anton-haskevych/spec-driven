import { allTasksDone, entryTaskCount } from "../core/phase-entry";
import { indentedPhaseLines, type PhaseLine } from "../core/progress";
import { error, warning, type Issue } from "./issue";

export type ReadPhaseEntry = (pointer: string) => string | undefined;

const TITLE_END = /\s*(→|->|phases\/).*$/;
const HEADING_OR_BLANK = /^\s*(#.*)?$/;
// Handoff once wrote this marker at a clean boundary; it now clears the note. Older notes still carry it.
const CLEAN_BOUNDARY = /^\s*\*No pending work\b.*\*\s*$/;

export function checkPhases(progressFile: string, phases: readonly PhaseLine[], readEntry: ReadPhaseEntry): Issue[] {
  return phases.flatMap((phase) => checkPhase(progressFile, phase, readEntry(phase.pointer)));
}

function checkPhase(progressFile: string, phase: PhaseLine, entry: string | undefined): Issue[] {
  const title = phase.title.replace(TITLE_END, "");
  if (entry === undefined) return [error(progressFile, `"${title}" points at ${phase.pointer}, which does not exist`)];

  const boxes = entryTaskCount(entry);
  if (phase.done && boxes.unchecked > 0) {
    return [warning(progressFile, `"${title}" is ticked but ${boxes.unchecked} sub-items in ${phase.pointer} are not`)];
  }
  if (!phase.done && allTasksDone(boxes)) {
    return [warning(progressFile, `"${title}" has every sub-item ticked in ${phase.pointer}; tick the phase`)];
  }
  return [];
}

export function checkInFlight(file: string, text: string, everyPhaseDone: boolean): Issue[] {
  if (!everyPhaseDone) return [];
  const pending = text.split("\n").some((line) => !HEADING_OR_BLANK.test(line) && !CLEAN_BOUNDARY.test(line));
  return pending ? [warning(file, "has pending notes but every phase is done; clear it or reopen a phase")] : [];
}

export function checkIndentedPhaseLines(progressFile: string, progress: string): Issue[] {
  return indentedPhaseLines(progress).map((text) => warning(progressFile, `indented phase line is invisible to the tools: ${text}`));
}
