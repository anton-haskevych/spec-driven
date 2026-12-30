import { headCommit, type Git } from "../core/git";
import { parseRef, phasesInRef } from "../core/phase-ref";
import { waitsOf } from "../core/phase-needs";
import { hasLanded } from "./landed-work";
import { destinationOf, phaseCommits, reachedOn, releasedHeads, type LandedWorld } from "./read-landed-work";
import type { Pick } from "./pick";

// Finished code that a setup or check phase needs and that its folder lacks: it is in a PR that is still open. The start goes
// on, because most of this work looks at something outside the folder.
export function neededCodeNotes(git: Git, world: LandedWorld, work: Pick): string[] {
  const state = world.states.get(work.spec), phase = state?.phases.find(({ id }) => id === work.phase), head = headCommit(git);
  if (!state || !phase || !world.layouts.get(work.spec)?.ownPlaces.has(work.phase)) return [];
  const needed = waitsOf(state, phase).flatMap((ref) => {
    const { target, phases } = ref.includes("#") ? parseRef(ref) : { target: work.spec, phases: ref };
    const there = world.states.get(target)?.phases.filter(({ code, done }) => code && done) ?? [];
    return phases ? phasesInRef(phases, there.map(({ id }) => id)).map((id) => ({ spec: target, phase: id })) : [];
  });
  return needed.flatMap((each) => {
    const commits = phaseCommits(world, each, undefined);
    if (!commits) return [];
    const here = { tip: () => head, tips: () => ({ ok: false, reason: "not asked" } as const) };
    const landed = hasLanded(commits, reachedOn(git, "HEAD", releasedHeads(world, each.spec), here));
    if (landed.kind === "landed") return [];
    const where = destinationOf(world, each) ?? "a branch that nobody can name";
    return [landed.kind === "unknown" ? `Nobody can tell whether the code of ${each.spec} ${each.phase} is in this folder. It is on ${where}: look there (git show origin/${where}:<path>).`
      : `The code of ${each.spec} ${each.phase}, which this phase needs, is not in this folder. It is on ${where}: look there (git show origin/${where}:<path>) and don't merge it.`];
  });
}
