import { headCommit, type Git } from "../core/git";
import { parseRef, phasesInRef } from "../core/phase-ref";
import { findSpecs } from "../core/spec-folders";
import { waitsOf } from "../core/phase-needs";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { PlanSource } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { hasLanded } from "./landed-work";
import { destinationOf, phaseCommits, reachedOn, releasedHeads, type LandedWorld } from "./read-landed-work";
import type { Pick } from "./pick";

export const neededCodeIn = (tree: string, git: Git, plans: PlanSource, work: Pick): string[] => neededCodeNotes(git, planWorld(plans, tree, work.spec, work.phase), work);

// The plans of this spec and of those its phase waits for, as this folder shows them.
function planWorld(plans: PlanSource, tree: string, spec: string, phase: string): LandedWorld {
  const stateOf = (name: string) => findSpecs(tree, name).slice(0, 1).map((folder) => [name, plans.state(folder)] as const);
  const own = stateOf(spec), state = own[0]?.[1], target = state?.phases.find(({ id }) => id === phase);
  const others = new Set(state && target ? neededWork(state, target).map((need) => need.spec) : []);
  others.delete(spec);
  const states = new Map([...own, ...[...others].flatMap(stateOf)]);
  return { plans, states, layouts: new Map([...states].map(([name, state]) => [name, specLayout(state, plans.joined(name)?.spec.specBranch)])),
    phaseTasks: (name, id) => plans.joined(name)?.phases.find((each) => each.id === id)?.tasks };
}

// Finished code that a setup or check phase needs and that its folder lacks: it is in a PR that is still open. The start goes
// on, because most of this work looks at something outside the folder.
export function neededCodeNotes(git: Git, world: LandedWorld, work: Pick): string[] {
  const state = world.states.get(work.spec), phase = state?.phases.find(({ id }) => id === work.phase), head = headCommit(git);
  if (!state || !phase || !world.layouts.get(work.spec)?.ownPlaces.has(work.phase)) return [];
  const refs = neededWork(state, phase), unread = refs.filter(({ spec }) => !world.states.has(spec)).map(({ spec }) => `This folder doesn't show the plan of ${spec}, which this phase needs, so nobody can tell whether its code is here.`);
  const needed = refs.flatMap(({ spec, phases }) => {
    const there = (world.states.get(spec)?.phases ?? []).filter(({ code, done }) => code && done).map(({ id }) => id);
    return (phases === undefined ? there : phasesInRef(phases, there)).map((id) => ({ spec, phase: id }));
  });
  return [...new Set(unread), ...needed.flatMap((each) => {
    const commits = phaseCommits(world, each, undefined);
    if (!commits) return [];
    const here = { tip: () => head, tips: () => ({ ok: false, reason: "not asked" } as const) };
    const landed = hasLanded(commits, reachedOn(git, "HEAD", releasedHeads(world, each.spec), here));
    if (landed.kind === "landed") return [];
    const where = destinationOf(world, each) ?? "a branch that nobody can name";
    return [landed.kind === "unknown" ? `Nobody can tell whether the code of ${each.spec} ${each.phase} is in this folder. It is on ${where}: look there (git show origin/${where}:<path>).`
      : `The code of ${each.spec} ${each.phase}, which this phase needs, is not in this folder. It is on ${where}: look there (git show origin/${where}:<path>) and don't merge it.`];
  })];
}

// What a phase waits for. Without `phases` it is a whole spec.
export function neededWork(state: SpecState, phase: PhaseState): { spec: string; phases?: string }[] {
  const own = state.phases.map(({ id }) => id);
  return waitsOf(state, phase).map((ref) => {
    if (!ref.includes("#")) return phasesInRef(ref, own).length ? { spec: state.spec.name, phases: ref } : { spec: ref };
    const { target, phases } = parseRef(ref);
    return { spec: target, ...(phases !== undefined && { phases }) };
  });
}
