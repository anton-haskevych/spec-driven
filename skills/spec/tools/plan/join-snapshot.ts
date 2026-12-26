import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { parseFrontmatter } from "../core/frontmatter";
import { EDGE_KEYS } from "../core/phase-edges";
import type { SpecDocs } from "../core/spec-docs";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { documentsAt } from "../mainline/main-documents";
import { withoutBoardLines } from "./banner";
import { deliverablesSection, taskLineIndexes } from "./deliverables";
import { filePlanProblem, phaseFileProblem } from "./file-obligations";
import { planJoin } from "./join";
import { HISTORY } from "./revision/history";
import type { JoinedPlan } from "./state-source";
import { tidyPhaseText } from "./tidy";

export function joinSnapshot(git: Git, plan: JoinedPlan): SpecDocs | undefined {
  const original = documentsAt(git, plan.spec.joinedFrom);
  if (!original.ok) return;
  const folders = original.value.named(plan.spec.name);
  return folders.length === 1 ? folders[0] : undefined;
}

function removedContent(text: string) {
  const parsed = parseFrontmatter(text);
  if (parsed.kind === "invalid") return;
  const data = parsed.kind === "ok" ? parsed.data : {};
  const lines = parsed.body.split("\n");
  return {
    edges: EDGE_KEYS.map(key => data[key]), gate: data.gate,
    tasks: taskLineIndexes(lines, deliverablesSection(lines)).map(index => lines[index]),
  };
}

// A held file can outlive the rest of a tidy. Recover the original order from the join commit.
export function snapshotProblem(original: SpecDocs | undefined, folder: SpecDocs, plan: JoinedPlan, edits: readonly { pointer: string }[] = []): string | undefined {
  if (!original || original.path !== folder.path) return "Cannot verify the original file plan for " + folder.name;
  if (original.read(HISTORY) !== folder.read(HISTORY)) return HISTORY + " changed since join";
  const state = loadSpecStateFromFiles(original);
  const problem = filePlanProblem(state, plan.phases);
  if (problem) return problem;
  const expected = planJoin({ spec: folder.name, joinedAt: plan.spec.joinedAt, trees: [], onBase: original.has,
    base: { tree: "original", head: plan.spec.joinedFrom, state } });
  if ("refused" in expected) return expected.refused;
  if (state.fileRevision && (plan.spec.planVersion < expected.spec.planVersion ||
    (plan.spec.planVersion === expected.spec.planVersion && !isDeepStrictEqual(plan.spec.preferredOrder, expected.spec.preferredOrder))))
    return HISTORY + ": unmatched version or order";
  const outside = edits.find(edit => edit.pointer !== "progress.md" &&
    !expected.phases.some(phase => !phase.retired && phase.file === edit.pointer));
  if (outside) return outside.pointer + ": outside the joined file plan";
  for (const phase of expected.phases) {
    const doc = plan.phases.find(p => p.id === phase.id);
    if (!doc || phase.file !== doc.file) return phase.file + ": missing board phase";
    if (state.fileRevision) {
      if (!!phase.retired !== !!doc.retired || phase.transferred?.some(id => !doc.transferred?.includes(id)))
        return phase.file + ": unmatched phase history";
      const missing = phase.tasks.find(task => !doc.tasks.some(t => t.id === task.id && t.text === task.text));
      if (missing) return phase.file + ": unmatched revised task " + missing.id;
    }
    if (phase.retired) continue;
    const edges = ["needs", "needsMerged", "needsDeployed", "sameFilesAs"] as const;
    if (doc.gate !== phase.gate || doc.pr !== phase.pr || edges.some(key => phase[key]?.some(ref => !doc[key]?.includes(ref))))
      return phase.file + ": unmatched dependencies, approval or PR group";
    const text = folder.read(doc.file);
    if (text === undefined) return doc.file + ": missing file";
    const before = original.read(doc.file)!;
    if (text === before || text === tidyPhaseText(before)) continue;
    const issue = phaseFileProblem(text, doc);
    if (issue) return doc.file + ": " + issue;
    if (!isDeepStrictEqual(removedContent(text), removedContent(before))) return doc.file + ": plan changed since join";
  }
}

export function progressChanged(original: SpecDocs, folder: SpecDocs) {
  return withoutBoardLines(original.read("progress.md") ?? "").trim() !== withoutBoardLines(folder.read("progress.md") ?? "").trim();
}
