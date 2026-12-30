import { tasksInFiles } from "../plan/entry-tasks";
import { lostRequests, readRequested } from "../plan/requested";
import { projectWaits } from "../plan/wait-graph";
import { changedWaits, fileWaits } from "../ready/work-waits";
import type { SpecSource } from "../plan/state-source";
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
import { taskContentIssues } from "../doctor/task-phases";

type Nodes = ReadonlyMap<string, SpecNode<AnySpec>>;

export function issuesIntroducedBy(spec: AnySpec, edits: readonly FileEdit[], nodes: Nodes = new Map(), source?: SpecSource): Issue[] {
  const { path, read } = docsOf(spec);
  const planned = new Map(edits.map((edit) => [edit.file, edit.text]));
  const folder = { name: spec.name, dir: path };
  const next = (each: string) => planned.get(join(path, each)) ?? read(each);
  const introduced = newIssues(phaseIssues(folder, read, nodes), phaseIssues(folder, next, nodes));
  const stateWas = specStateFrom(folder, read), stateNow = specStateFrom(folder, next);
  const lost = lostRequests(readRequested(read("CLAUDE.md") ?? ""), tasksInFiles(stateWas), tasksInFiles(stateNow));
  if (lost) introduced.push({ file: path, severity: "error", problem: lost });
  const was = fileWaits(stateWas);
  const now = fileWaits(stateNow);
  if (JSON.stringify(was) !== JSON.stringify(now)) {
    const before = projectWaits(nodes, source);
    before.set(spec.name, was);
    const problems = changedWaits(before, new Map([[spec.name, now]]));
    for (const problem of problems) introduced.push({ file: path, severity: "error", problem });
  }
  return introduced;
}

function phaseIssues(spec: SpecFolder, read: ReadSpecFile, nodes: Nodes): Issue[] {
  const lines = parsePhaseLines(read("progress.md") ?? "");
  const state = specStateFrom(spec, read);
  return [
    ...checkPhases(join(spec.dir, "progress.md"), lines, read),
    ...taskContentIssues(state),
    ...phaseEdgeIssues(state, nodes),
  ];
}

