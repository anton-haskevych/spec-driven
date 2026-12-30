import { mayStart } from "../../crew/rules/release-hold";
import { shipsAloneIn } from "../docs/spec-branch-rules";
import { isDeepStrictEqual } from "node:util";
import { isGateItem } from "../../core/gate";
import { prerequisiteRefs } from "../../core/phase-edges";
import { changedWaits, waitTargets, type WaitGraph } from "../../ready/work-waits";
import type { SpecNode } from "../../graph/nodes";
import { describeRef, incomingRefs } from "../../phases/review-refs";
import { proofProblems } from "../docs/work-proof";
import { readPhaseDoc } from "../docs/phase-doc";
import { shipAloneMoves } from "../docs/spec-branch-rules";
import { specPlanProblems } from "../docs/spec-plan";
import { preferredGroups } from "../docs/preferred-groups";
import type { JoinedPlan } from "../state-source";
import { deployedProblem } from "../ops/edit-guards";
import { movedApprovals } from "./approvals";
import { applySteps, type Step } from "./steps";
import { aboutPhase } from "../../questions/question-doc";
import { labelsIn, lostRequests, type SpecRequests } from "../requested";
import { within, type Plans } from "./transfer";

function validate(before: JoinedPlan, after: JoinedPlan, moved: ReadonlySet<string>) {
  const problems = [...proofProblems(before.phases, after.phases), ...specPlanProblems(after.spec, after.phases), ...shipAloneMoves(before.spec, before.phases, after.phases)];
  for (const phase of after.phases) problems.push(...readPhaseDoc(phase).problems);
  for (const phase of before.phases) {
    const revised = after.phases.find(p => p.id === phase.id);
    if (!revised) throw Error("Missing phase " + phase.id);
    if (before.spec.specBranch && revised.pr !== phase.pr) throw Error("PR layout is frozen");
    if (phase.gate && !revised.retired && revised.gate !== phase.gate && !moved.has(phase.id)) throw Error("Approval kind must be preserved");
    const onlyMovedOut = { ...revised, tasks: phase.tasks, transferred: phase.transferred };
    if (phase.deployed && (deployedProblem(phase, revised).length || !isDeepStrictEqual({ ...phase, transferred: phase.transferred }, onlyMovedOut))) throw Error("Cannot revise deployed work");
    if (!revised.retired && phase.gate && !moved.has(phase.id) && phase.tasks.some(t => t.gate || isGateItem(t.text)) &&
      !revised.tasks.some(t => t.gate || isGateItem(t.text))) throw Error("Retire or retain the remaining approval");
  }
  for (const phase of after.phases) {
    if (phase.tasks.some(t => /[\r\n]/.test(t.text)) || /[\r\n]/.test(phase.title)) throw Error("Expected single-line titles and tasks");
  }
  if (problems.length) throw Error(problems.join("; "));
}

// `isLater`: phases that were retired since it was agreed are left out.
function setOrder(target: JoinedPlan, order: unknown, isLater: boolean) {
  if (order !== undefined) {
    if (!Array.isArray(order)) throw Error("Expected order groups");
    const problems: string[] = [], active = target.phases.filter(p => !p.retired).map(p => p.id), groups = order.map(group => group?.phases);
    const left = isLater ? groups.map(ids => Array.isArray(ids) ? ids.filter(id => active.includes(id)) : ids).filter(ids => ids?.length !== 0) : groups;
    target.spec.preferredOrder = preferredGroups(left, active, problems);
    if (problems.length) throw Error(problems.join("; "));
  }
}


function effects(before: JoinedPlan, after: JoinedPlan) {
  return after.phases.flatMap(phase => {
    const prior = before.phases.find(p => p.id === phase.id);
    return isDeepStrictEqual(prior, phase) ? [] : [{ spec: before.spec.name, phase: phase.id, before: prior, after: phase }];
  });
}

// Two specs number their requests on their own, so a task that moves over must not pass for the other one's.
function keepRequested(before: Plans, after: Plans, requested: readonly SpecRequests[]) {
  const homes = new Map([...before].flatMap(([name, { phases }]) => phases.flatMap(phase => phase.tasks.map(task => [task.origin ?? aboutPhase(name, phase.id, task.id), name] as const))));
  const declares = (name: string | undefined, id: string) => requested.some(({ spec, requests }) => spec === name && Object.hasOwn(requests, id));
  for (const each of requested) {
    const plan = within(before, each.spec), next = within(after, each.spec), lost = lostRequests(each, plan.phases, next.phases);
    if (lost) throw Error(each.spec + ": " + lost);
    for (const { origin, text } of next.phases.flatMap(phase => phase.tasks)) {
      const from = origin === undefined ? undefined : homes.get(origin);
      const same = from !== each.spec && labelsIn(text).find(id => declares(from, id) && declares(each.spec, id));
      if (same) throw Error(`[${same}] means one request in ${from} and another in ${each.spec}. Give the task a label that is free in both before it moves: "${text}"`);
    }
  }
}

export interface Agreed { steps: readonly Step[]; order: unknown; isLater?: boolean; requested?: readonly SpecRequests[] }

// `held`: why a release has to end first. It fits all the same.
export function decideRevision(before: Plans, spec: string, { steps, order, isLater = false, requested = [] }: Agreed, initial: WaitGraph, nodes: ReadonlyMap<string, SpecNode>) {
  const { next: after, left } = applySteps(before, spec, steps), held: string[] = [];
  keepRequested(before, after, requested);
  setOrder(after.get(spec)!, order, isLater);
  const graph = new Map(initial);
  for (const [name, plan] of before) graph.set(name, plan.phases);
  const edits = new Map([...after].map(([name, plan]) => [name, plan.phases]));
  const final = new Map([...graph, ...edits]);
  const affected = [...before].flatMap(([name, plan]) => {
    const next = after.get(name)!;
    const outside = (phase: string) => incomingRefs(name, phase, graph, nodes);
    validate(plan, next, movedApprovals(before, after, name, outside));
    return effects(plan, next);
  });
  const dependencies = affected.map(row => {
    const { release, specBranch } = before.get(row.spec)!.spec;
    for (const phase of [row.before, row.after]) {
      if (!phase || !release) continue;
      const integrating = phase.code && !shipsAloneIn(specBranch ?? release.sealed, phase.pr);
      const hold = mayStart(release, { integrating, phase: phase.id, claim: "new", who: "other" });
      if (hold !== "yes") held.push(hold.reason);
    }
    const incoming = incomingRefs(row.spec, row.phase, graph, nodes);
    const whole = incomingRefs(row.spec, undefined, graph, nodes);
    if (row.after.retired && !row.before?.retired) {
      const consumers = row.after.retired.replacedBy?.includes("#") ? [...incoming, ...whole] : incoming;
      const conflict = consumers.find(ref => ref.location === "guide" || !before.has(ref.owner));
      if (conflict) throw Error("Unresolved reference outside revision: " + describeRef(conflict));
    }
    const outgoing = [...prerequisiteRefs(row.after), ...row.after.sameFilesAs ?? []].map(ref => {
      const { target, matches } = waitTargets(final, row.spec, ref);
      return { target, ref, phases: matches.map(({ id, code, work }) => ({ id, code, work })) };
    });
    return { incoming, whole, outgoing };
  });
  const problems = changedWaits(graph, edits);
  if (problems.length) throw Error(problems.join("; "));
  return { after, affected, dependencies, left, held };
}
