import { join } from "node:path";
import type { FileEdit } from "../core/apply-edits";
import { parsePhaseLines } from "../core/progress";
import type { SpecFolder } from "../core/spec-folders";
import { docsOf, type AnySpec, type ReadSpecFile } from "../core/spec-docs";
import { specStateFrom } from "../core/spec-state";
import { newIssues, type Issue } from "../doctor/issue";
import type { SpecNode } from "../graph/nodes";
import { phaseEdgeIssues } from "../doctor/phase-edges";
import { checkPhases } from "../doctor/phases";
import { taskPhaseIssues } from "../doctor/task-phases";

type Nodes = ReadonlyMap<string, SpecNode>;

export function issuesIntroducedBy(spec: AnySpec, edits: readonly FileEdit[], nodes: Nodes = new Map()): Issue[] {
  const { path, read } = docsOf(spec);
  const planned = new Map(edits.map((edit) => [edit.file, edit.text]));
  const folder = { name: spec.name, dir: path };
  return newIssues(phaseIssues(folder, read, nodes), phaseIssues(folder, (each) => planned.get(join(path, each)) ?? read(each), nodes));
}

function phaseIssues(spec: SpecFolder, read: ReadSpecFile, nodes: Nodes): Issue[] {
  const lines = parsePhaseLines(read("progress.md") ?? "");
  const state = specStateFrom(spec, read);
  return [
    ...checkPhases(join(spec.dir, "progress.md"), lines, read),
    ...taskPhaseIssues(state),
    ...phaseEdgeIssues(state, nodes),
  ];
}

