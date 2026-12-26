import { parseFrontmatter } from "../core/frontmatter";
import { outlineMarkdown } from "../core/markdown";
import { EDGE_KEYS } from "../core/phase-edges";
import { PHASE_POINTER, unparsedPhaseTail } from "../core/progress";
import type { SpecState } from "../core/spec-state";
import { ON_BOARD } from "../phases/template";
import { deliverablesSection, isCheckboxLine, linesOutsideFences, taskLineIndexes } from "./deliverables";
import type { PhaseDoc } from "./docs/phase-doc";
import { entryTasks, taskKey } from "./entry-tasks";
import { phaseDocDone } from "./state-source";

// A completed phase can break the chain of direct waits in a linear plan.
export function keepLinearWaits(phases: PhaseDoc[]) {
  let open: string | undefined;
  for (const phase of phases) {
    if (phaseDocDone(phase)) continue;
    if (open && !phase.needs.includes(open)) phase.needs.push(open);
    open = phase.id;
  }
}

export function filePlanProblem(state: SpecState, phases: readonly PhaseDoc[]): string | undefined {
  if (state.unreadableHistory) return "Unreadable file history in revision.json";
  const progress = state.fileProgress ?? "";
  const boxes = outlineMarkdown(progress).tasks;
  const unmatched = boxes.find(box => box.depth || !PHASE_POINTER.test(box.text));
  if (!state.phases.length) return state.spec.name + " stays in files: its plan has " + boxes.length +
    " boxes but no phases the board can hold. Nothing was changed. See progress.md.";
  if (unmatched) return "progress.md: unmatched work “" + unmatched.text + "”";
  for (const box of boxes) {
    const extra = unparsedPhaseTail(box.text, box.checked);
    if (extra) return "progress.md: unmatched text “" + extra + "”";
  }
  const lines = progress.split("\n");
  const indexes = linesOutsideFences(lines).filter(index => isCheckboxLine(lines[index]!));
  if (indexes.length !== state.phases.length || boxes.length !== indexes.length ||
    new Set(state.phases.map(p => p.id)).size !== indexes.length || new Set(state.phases.map(p => p.pointer)).size !== indexes.length)
    return "progress.md: cannot match every phase row";
  for (const index of indexes) {
    const next = lines[index + 1];
    if (next && /^\s+\S/.test(next) && !isCheckboxLine(next)) return "progress.md: unmatched condition “" + next.trim() + "”";
  }
  for (const phase of state.phases) {
    const doc = phases.find(p => p.id === phase.id && p.file === phase.pointer);
    if (phase.entry === undefined || !doc) return phase.pointer + ": missing phase";
    if ((phase.done && !phaseDocDone(doc)) || (phase.deployed && (!doc.deployed || (phase.deployedOn && doc.deployed !== phase.deployedOn))))
      return "progress.md: unmatched completion of phase " + phase.id;
    const problem = phaseFileProblem(phase.entry, doc);
    if (problem) return phase.pointer + ": " + problem;
  }
}

export function phaseFileProblem(text: string, phase: PhaseDoc): string | undefined {
  const parsed = parseFrontmatter(text);
  if (parsed.kind === "invalid") return "unreadable frontmatter";
  if (parsed.kind === "ok") {
    for (const key of EDGE_KEYS) {
      const value = parsed.data[key];
      if (value === undefined) continue;
      const values = key !== "pr" && Array.isArray(value) ? value : [value];
      if (values.some(item => typeof item !== "string" && typeof item !== "number")) return "unreadable " + key;
    }
  }
  const lines = parsed.body.split("\n");
  const removed = taskLineIndexes(lines, deliverablesSection(lines));
  for (const index of removed) {
    const line = lines[index]!;
    if (!isCheckboxLine(line) && line !== ON_BOARD) return "unmatched condition “" + line.trim() + "”";
  }
  const entries = entryTasks(text);
  if (outlineMarkdown(parsed.body).tasks.length > entries.length) return "unmatched checklist outside the plan";
  const remaining = [...phase.tasks];
  for (const entry of entries) {
    const index = remaining.findIndex(t => taskKey(t.text) === taskKey(entry.text));
    const task = remaining[index];
    if (!task || (entry.done && (!task.done || task.unpushed)) || (entry.evidence && entry.evidence !== task.evidence)
      || (entry.gate && !task.gate)) return "unmatched task “" + entry.text + "”";
    remaining.splice(index, 1);
  }
}
