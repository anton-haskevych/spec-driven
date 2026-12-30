import type { GateKind } from "../core/gate";
import type { WorkKind } from "../core/work-kind";
import type { JoinedPlan } from "./state-source";

// What of a plan is compared.
export interface PhaseShape {
  id: string;
  title?: string;
  // Its words, or anything that is another one when they are.
  outcome?: string;
  // An old phase can lack it, and then nobody wrote down which kind it is.
  work?: WorkKind;
  gate?: GateKind;
  // Tasks that went to another spec.
  transferred?: string[];
  pr?: string;
  needs: string[];
  needsMerged?: string[];
  needsDeployed?: string[];
  sameFilesAs?: string[];
  why?: Record<string, string>;
  tasks: TaskShape[];
}

export interface TaskShape {
  id: string;
  // Its words, or anything that is another one when they are.
  text: string;
}

export interface PlanChange {
  phases: string[];
  text: string;
  // Tasks with new words.
  worded?: string[];
  // Its words tell more: the new outcome, or why the phase was retired.
  quotes?: "outcome" | "retirement";
}

export function phaseShapes(plan: Pick<JoinedPlan, "phases">): PhaseShape[] {
  return plan.phases.map((phase) => ({ id: phase.id, title: phase.title, outcome: phase.outcome, work: phase.work, gate: phase.gate, transferred: phase.transferred,
    ...(phase.pr ? { pr: phase.pr } : {}), needs: [...phase.needs],
    needsMerged: phase.needsMerged, needsDeployed: phase.needsDeployed, sameFilesAs: phase.sameFilesAs, why: phase.why, tasks: phase.tasks.map(({ id, text }) => ({ id, text })) }));
}

export function planChanges(from: readonly PhaseShape[], to: readonly PhaseShape[]): PlanChange[] {
  const before = new Map(from.map((phase) => [phase.id, phase]));
  const homeBefore = taskHomes(from);
  const kept = to.filter((phase) => before.has(phase.id));
  return [
    ...to.filter((phase) => !before.has(phase.id)).map((phase) => newPhase(phase, homeBefore)),
    ...from.filter((phase) => !to.some((each) => each.id === phase.id)).map(({ id }) => ({ phases: [id], text: `phase ${id} removed`, quotes: "retirement" as const })),
    ...kept.flatMap((phase) => newTerms(before.get(phase.id), phase)),
    ...kept.flatMap((phase) => newPr(before.get(phase.id), phase)),
    ...movedTasks(kept, homeBefore),
    ...kept.flatMap((phase) => addedTasks(phase, homeBefore)),
    ...kept.flatMap((phase) => removedTasks(before.get(phase.id), phase, taskHomes(to))),
    ...kept.flatMap((phase) => rewordedTasks(before.get(phase.id), phase)),
    ...kept.flatMap((phase) => newNeeds(before.get(phase.id), phase)),
  ];
}

function taskHomes(phases: readonly PhaseShape[]): Map<string, string> {
  return new Map(phases.flatMap((phase) => phase.tasks.map(({ id }): [string, string] => [id, phase.id])));
}

const idsOf = (tasks: readonly TaskShape[]) => tasks.map(({ id }) => id);

// A new phase holding tasks that were another phase's is that phase split.
function newPhase({ id, tasks }: PhaseShape, homeBefore: Map<string, string>): PlanChange {
  const source = idsOf(tasks).map((task) => homeBefore.get(task)).find((home) => home !== undefined);
  return source ? { phases: [source, id], text: `phase ${source} split into ${source} and ${id}` } : { phases: [id], text: `phase ${id} added` };
}

// What the phase is for and what it waits for a person with. They come first, because news shows only a few changes.
function newTerms(before: PhaseShape | undefined, { id, title, outcome, work, gate }: PhaseShape): PlanChange[] {
  if (!before) return [];
  const about = (text: string, quotes?: "outcome"): PlanChange => ({ phases: [id], text: `phase ${id} ${text}`, ...(quotes && { quotes }) });
  return [
    ...before.gate !== gate ? [about(gate ? `has the gate "${gate}" now` : "has no gate any more")] : [],
    ...before.work && work && before.work !== work ? [about(`is ${work} work now`)] : [],
    ...before.outcome !== outcome ? [about("has another outcome", "outcome")] : [],
    ...before.title !== title ? [about(`is called "${title}" now`)] : [],
  ];
}

function newPr(before: PhaseShape | undefined, { id, pr }: PhaseShape): PlanChange[] {
  if (!before || before.pr === pr) return [];
  return [{ phases: [id], text: pr ? `phase ${id} moved to PR ${pr}` : `phase ${id} left PR ${before.pr}` }];
}

function movedTasks(kept: readonly PhaseShape[], homeBefore: Map<string, string>): PlanChange[] {
  return kept.flatMap((phase) => {
    const arrived = idsOf(phase.tasks).filter((id) => homeBefore.has(id) && homeBefore.get(id) !== phase.id);
    const homes = [...new Set(arrived.map((id) => homeBefore.get(id)!))];
    return arrived.length === 0 ? [] : [{ phases: [...homes, phase.id], text: `${arrived.join(", ")} moved to phase ${phase.id}` }];
  });
}

function addedTasks({ id: phase, tasks }: PhaseShape, homeBefore: Map<string, string>): PlanChange[] {
  const added = idsOf(tasks).filter((id) => !homeBefore.has(id));
  return added.length === 0 ? [] : [{ phases: [phase], text: `${added.join(", ")} added to phase ${phase}`, worded: added }];
}

function removedTasks(before: PhaseShape | undefined, { id: phase, transferred = [] }: PhaseShape, homeAfter: Map<string, string>): PlanChange[] {
  const gone = idsOf(before?.tasks ?? []).filter((id) => !homeAfter.has(id)), [moved, removed] = [gone.filter((id) => transferred.includes(id)), gone.filter((id) => !transferred.includes(id))];
  return [
    ...moved.length ? [{ phases: [phase], text: `${moved.join(", ")} moved to another spec` }] : [],
    ...removed.length ? [{ phases: [phase], text: `${removed.join(", ")} removed` }] : [],
  ];
}

function rewordedTasks(before: PhaseShape | undefined, { id: phase, tasks }: PhaseShape): PlanChange[] {
  const words = new Map(before?.tasks.map(({ id, text }) => [id, text]));
  const reworded = tasks.flatMap(({ id, text }) => words.has(id) && words.get(id) !== text ? [id] : []);
  return reworded.length === 0 ? [] : [{ phases: [phase], text: `${reworded.join(", ")} reworded`, worded: reworded }];
}

function newNeeds(before: PhaseShape | undefined, phase: PhaseShape): PlanChange[] {
  const waits = ({ needs, needsMerged = [], needsDeployed = [], sameFilesAs = [], why = {} }: PhaseShape) =>
    ({ needs, "needs-merged": needsMerged, "needs-deployed": needsDeployed, "same-files-as": sameFilesAs, why });
  const comparable = (row: PhaseShape) => JSON.stringify({ ...waits(row), why: Object.entries(row.why ?? {}).sort() });
  if (!before || comparable(before) === comparable(phase)) return [];
  const { why, ...edges } = waits(phase);
  const parts = Object.entries(edges).flatMap(([kind, ids]) => ids.length ? [kind + " " + ids.join(", ")] : []);
  for (const [ref, reason] of Object.entries(why)) parts.push("why " + ref + " " + reason);
  return [{ phases: [phase.id], text: "phase " + phase.id + (parts.length ? " now " + parts.join(" · ") : " needs nothing now") }];
}
