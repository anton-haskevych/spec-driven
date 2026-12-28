import { filePlanProblem, keepLinearWaits } from "./file-obligations";
import { EXPORTED } from "./banner";
import { firstSentence } from "../core/phase-entry";
import type { PhaseState, SpecState } from "../core/spec-state";
import { RECORD_LAYOUT } from "../record/layout";
import { phaseNeeds } from "../ready/ready-set";
import { withoutUndefined } from "../core/read-fields";
import type { PhaseDoc } from "./docs/phase-doc";
import { missingPrDocs, type PrDoc } from "./docs/pr-doc";
import type { SpecDoc } from "./docs/spec-doc";
import { guardedSpec } from "./docs/release-checks";
import { specPlanProblems } from "./docs/spec-plan";
import { incompatibleCopy, matchPhaseTasks, tasksSince, type TaskCopy } from "./join-tasks";
import { restoreIds } from "./revision/history";
import type { CopiedFromFiles } from "./upgrade";
import { notesStep } from "./upgrade-notes";
import type { QuestionDoc } from "../questions/question-doc";
import type { SpecCardSeed } from "../cards/spec-card";

// One copy of a spec: the default branch's, or a worktree's (`tree` is its folder name).
export interface JoinCopy {
  tree: string;
  head: string;
  state: SpecState;
  baseline?: SpecState;
}

export interface JoinInput {
  spec: string;
  base: JoinCopy;
  trees: readonly JoinCopy[];
  // Whether a phase's prose file exists on the default branch.
  onBase(pointer: string): boolean;
  joinedAt: string;
  // The default branch's spec fields and PR numbers for the planned phases; without it, no field is set and
  // every group is not opened.
  copy?: (phases: readonly PhaseDoc[]) => CopiedFromFiles & { left: string[] };
}

// `recorded`: what a tree added that main lacked; `left`: disagreements nothing was written for.
export interface JoinPlan {
  exported?: true;
  spec: SpecDoc;
  phases: PhaseDoc[];
  // The parks its in-flight files held, as question documents.
  questions: QuestionDoc[];
  prs: PrDoc[];
  // The spec's card, made in the join's batch when no card covers it.
  card?: SpecCardSeed;
  recorded: string[];
  left: string[];
}

interface PhaseCopy {
  copy: JoinCopy;
  phase: PhaseState;
}

// Every copy of one phase; the first is the one ids and prose come from (main's when main has it).
type PhaseCopies = [PhaseCopy, ...PhaseCopy[]];

function freshMarks(copy: JoinCopy): JoinCopy {
  if (!copy.baseline) return copy;
  const phases = copy.state.phases.map(phase => {
    const prior = copy.baseline?.phases.find(p => p.id === phase.id);
    if (!prior) return phase;
    const deployed = phase.deployed && (!prior.deployed || phase.deployedOn !== prior.deployedOn);
    return { ...phase, done: phase.done && !prior.done, deployed, deployedOn: deployed ? phase.deployedOn : undefined };
  });
  return { ...copy, state: { ...copy.state, phases } };
}

export function planJoin(request: JoinInput): JoinPlan | { refused: string } {
  const input = { ...request, trees: request.trees.map(freshMarks) };
  const { merged, left } = mergePhaseLists(input);
  const where = (copy: JoinCopy) => (copy === input.base ? `on ${copy.tree}` : `in tree ${copy.tree}`);
  const order: SpecState = { ...input.base.state, phases: merged.map(([primary]) => primary.phase) };
  const recorded: string[] = [];
  const phases = merged.map((copies, index) => {
    const [primary, ...others] = copies;
    const taskCopy = ({ copy, phase }: PhaseCopy): TaskCopy => ({
      where: where(copy), head: copy.head,
      tasks: tasksSince(phase.entry ?? "", copy.baseline?.phases.find(p => p.id === phase.id)?.entry).entries,
    });
    const first = taskCopy(primary);
    const compatible = others.map(candidate => ({ candidate, other: taskCopy(candidate) })).filter(({ candidate, other }) => {
      const problem = incompatibleCopy(primary.phase, candidate.phase, first.tasks, other.tasks);
      if (problem) left.push(`phase ${primary.phase.id} ${other.where}: ${problem}, evidence left there`);
      return !problem;
    });
    const matched = matchPhaseTasks(primary.phase.id, first, compatible.map(c => c.other));
    recorded.push(...matched.recorded);
    left.push(...matched.left);
    return phaseDocOf([primary, ...compatible.map(c => c.candidate)], phaseNeeds(order, primary.phase, index), matched.tasks, input.joinedAt);
  });
  if (!order.phases.some(phase => phase.edges.declared)) keepLinearWaits(phases);
  const refused = filePlanProblem(input.base.state, phases);
  if (refused) return { refused };
  if (!left.length) for (const tree of input.trees) {
    const problem = filePlanProblem(tree.state, phases, "tree", tree.baseline);
    if (problem) return { refused: where(tree) + ": " + problem };
  }
  const history = input.base.state.fileRevision;
  if (history) {
    try {
      const restored = phases.map(phase => restoreIds(phase, history.phases));
      phases.splice(0, phases.length, ...restored, ...history.phases.filter(p => p.retired));
    } catch (error) { return { refused: String(error) }; }
  }
  const copied = input.copy?.(phases);
  left.push(...(copied?.left ?? []));
  const fields = copied?.fields ?? {};
  const spec: SpecDoc = guardedSpec({ name: input.spec, planVersion: 1, phases: phases.map((phase) => phase.id), joinedAt: input.joinedAt, joinedFrom: input.base.head, layout: RECORD_LAYOUT, ...fields }, phases);
  if (history) {
    spec.planVersion = history.version;
    if (history.order) spec.preferredOrder = history.order;
  }
  const problems = specPlanProblems(spec, phases);
  if (problems.length > 0) return { refused: `${input.spec}'s plan has problems: ${problems.join("; ")}` };
  const prs = copied?.prs ?? missingPrDocs(input.spec, phases, () => false);
  const noted = copied?.notes ? notesStep({ spec, phases }, copied.notes, input.joinedAt) : { phases, questions: [] };
  const exported = input.base.state.fileProgress?.split("\n").includes(EXPORTED);
  return { spec, ...(exported && { exported: true }), phases: noted.phases, questions: noted.questions, prs, ...(copied?.card ? { card: copied.card } : {}), recorded, left: [...new Set(left)] };
}

// Main's phases in main's order; a phase only in a tree goes after the phase it follows there, when its
// file is on main (no other tree could open it otherwise).
function mergePhaseLists(input: JoinInput): { merged: PhaseCopies[]; left: string[] } {
  const merged: PhaseCopies[] = input.base.state.phases.map((phase) => [{ copy: input.base, phase }]);
  const left: string[] = [];
  const indexOf = (id: string) => merged.findIndex(([first]) => first.phase.id === id);
  for (const copy of input.trees) {
    copy.state.phases.forEach((phase, position) => {
      const at = indexOf(phase.id);
      if (at !== -1) merged[at]?.push({ copy, phase });
      else if (copy.baseline?.phases.some(old => old.id === phase.id)) left.push(`phase ${phase.id} in tree ${copy.tree} was removed on ${input.base.tree}`);
      else if (!input.onBase(phase.pointer)) left.push(`phase ${phase.id} is only in tree ${copy.tree} and its file is not on ${input.base.tree}; not added`);
      else merged.splice(indexAfter(copy.state.phases.slice(0, position), indexOf), 0, [{ copy, phase }]);
    });
  }
  return { merged, left };
}

function indexAfter(earlier: readonly PhaseState[], indexOf: (id: string) => number): number {
  const placed = earlier.map((phase) => indexOf(phase.id)).filter((index) => index !== -1);
  return placed.length === 0 ? 0 : Math.max(...placed) + 1;
}

function phaseDocOf(copies: PhaseCopies, needs: string[], tasks: PhaseDoc["tasks"], joinedAt: string): PhaseDoc {
  const [{ phase }] = copies;
  const { edges } = phase;
  const deployedCopy = copies.find((candidate) => candidate.phase.deployed)?.phase;
  const outcome = phase.summary?.outcome ? firstSentence(phase.summary.outcome) : undefined;
  return withoutUndefined({
    id: phase.id,
    title: phase.name,
    outcome: outcome ? `${outcome}.` : "",
    file: phase.pointer,
    needs,
    needsMerged: edges.needsMerged.length > 0 ? edges.needsMerged : undefined,
    needsDeployed: edges.needsDeployed.length > 0 ? edges.needsDeployed : undefined,
    sameFilesAs: edges.sameFilesAs.length > 0 ? edges.sameFilesAs : undefined,
    pr: edges.pr,
    due: phase.schedule.due,
    work: phase.work,
    why: phase.why,
    code: phase.code,
    playbook: phase.playbook,
    gate: phase.gate,
    deployed: deployedCopy ? (deployedCopy.deployedOn ?? joinedAt.slice(0, 10)) : undefined,
    tasks,
  });
}
