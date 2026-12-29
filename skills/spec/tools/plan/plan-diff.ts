import type { JoinedPlan } from "./state-source";

// What of a plan is compared.
export interface PhaseShape {
  id: string;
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
}

export function phaseShapes(plan: Pick<JoinedPlan, "phases">): PhaseShape[] {
  return plan.phases.map((phase) => ({ id: phase.id, ...(phase.pr ? { pr: phase.pr } : {}), needs: [...phase.needs],
    needsMerged: phase.needsMerged, needsDeployed: phase.needsDeployed, sameFilesAs: phase.sameFilesAs, why: phase.why, tasks: phase.tasks.map(({ id, text }) => ({ id, text })) }));
}

export function planChanges(from: readonly PhaseShape[], to: readonly PhaseShape[]): PlanChange[] {
  const before = new Map(from.map((phase) => [phase.id, phase]));
  const homeBefore = taskHomes(from);
  const kept = to.filter((phase) => before.has(phase.id));
  return [
    ...to.filter((phase) => !before.has(phase.id)).map((phase) => newPhase(phase, homeBefore)),
    ...from.filter((phase) => !to.some((each) => each.id === phase.id)).map(({ id }) => ({ phases: [id], text: `phase ${id} removed` })),
    ...kept.flatMap((phase) => newPr(before.get(phase.id), phase)),
    ...movedTasks(kept, homeBefore),
    ...kept.flatMap((phase) => addedTasks(phase, homeBefore)),
    ...removedTasks(from, taskHomes(to)),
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

function removedTasks(from: readonly PhaseShape[], homeAfter: Map<string, string>): PlanChange[] {
  return from.flatMap(({ id: phase, tasks }) => {
    const gone = idsOf(tasks).filter((id) => !homeAfter.has(id));
    return gone.length === 0 ? [] : [{ phases: [phase], text: `${gone.join(", ")} removed` }];
  });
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
