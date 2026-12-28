import { linearPredecessors } from "../core/work-kind";
import { parseFrontmatter } from "../core/frontmatter";
import { outlineMarkdown } from "../core/markdown";
import { EDGE_KEYS } from "../core/phase-edges";
import { PHASE_POINTER, unparsedPhaseTail } from "../core/progress";
import type { SpecState } from "../core/spec-state";
import { ON_BOARD } from "../phases/template";
import { deliverablesSection, isCheckboxLine, linesOutsideFences, taskLineIndexes } from "./deliverables";
import type { PhaseDoc } from "./docs/phase-doc";
import { taskKey } from "./entry-tasks";
import { matchingIndexes, tasksSince } from "./join-tasks";
import { phaseDocDone } from "./state-source";

// A completed phase can break the chain of direct waits in a linear plan.
export function keepLinearWaits(phases: PhaseDoc[]) {
  for (const [index, phase] of phases.entries()) {
    if (phaseDocDone(phase)) continue;
    for (const open of linearPredecessors(phases, index, p => !phaseDocDone(p))) {
      if (!phase.needs.includes(open.id)) phase.needs.push(open.id);
    }
  }
}

export function filePlanProblem(state: SpecState, phases: readonly PhaseDoc[], source: "tree" | "main" = "main", baseline?: SpecState): string | undefined {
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
    const edges = ["needs", "needsMerged", "needsDeployed", "sameFilesAs"] as const;
    if (phase.gate !== doc.gate || phase.edges.pr !== doc.pr ||
      edges.some(key => phase.edges[key].some(ref => !doc[key]?.includes(ref))))
      return phase.pointer + ": unmatched dependencies, approval or PR group";
    const original = baseline?.phases.find(p => p.id === phase.id)?.entry;
    const problem = phaseFileProblem(phase.entry, doc, source, original);
    if (problem) return phase.pointer + ": " + problem;
  }
}

export function phaseFileProblem(text: string, phase: PhaseDoc, source: "tree" | "main" = "main", original?: string): string | undefined {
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
  const { entries, problem } = tasksSince(text, original);
  if (problem) return problem;
  if (outlineMarkdown(parsed.body).tasks.length > entries.length) return "unmatched checklist outside the plan";
  const remaining = [...phase.tasks];
  for (const entry of entries) {
    const index = source === "tree" ? matchingIndexes(remaining.map(t => taskKey(t.text)), entry)[0] ?? -1
      : remaining.findIndex(t => taskKey(t.text) === taskKey(entry.text));
    const task = remaining[index];
    const fresh = entry.done && !entry.inherited;
    if (!task || (entry.reopened && task.done) || (entry.gate && !task.gate) ||
      (fresh && (!task.done || task.unpushed || (entry.evidence && entry.evidence !== task.evidence))))
      return "unmatched task “" + entry.text + "”";
    remaining.splice(index, 1);
  }
}
