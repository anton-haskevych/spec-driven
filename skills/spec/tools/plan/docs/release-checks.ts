import { requiresCommitNow } from "./work-proof";
import { MERGE_WAIT_LAYOUT, RECORD_LAYOUT, WORK_PROOF_LAYOUT } from "../../record/layout";
import type { PhaseDoc } from "./phase-doc";
import type { SpecDoc } from "./spec-doc";

type ReleaseWaits = Pick<PhaseDoc, "needsMerged" | "needsDeployed">;

export function waitsForRelease({ needsMerged, needsDeployed }: ReleaseWaits): boolean {
  return Boolean(needsMerged?.length || needsDeployed?.length);
}

// An older plugin drops a merge wait it can't read, and replays a code tick into a task that has since become a
// release check. The spec's own layout keeps it off this spec. It never goes back down.
export function guardedSpec(spec: SpecDoc, phases: readonly PhaseDoc[], before: readonly PhaseDoc[] = []): SpecDoc {
  if (requiresCommitNow(before, phases)) return { ...spec, layout: Math.max(spec.layout, WORK_PROOF_LAYOUT) };
  if (!phases.some((phase) => phase.needsMerged?.length) && !movedIntoReleaseCheck(before, phases)) return spec;
  return { ...spec, layout: Math.max(spec.layout, MERGE_WAIT_LAYOUT) };
}

// Raising the layout past an unfinished upgrade would skip it: the fields still in files would stop being read.
export function guardProblem(before: SpecDoc, after: SpecDoc): string | undefined {
  if (after.layout === before.layout || before.layout >= RECORD_LAYOUT) return undefined;
  return `${before.name} is still on board layout ${before.layout}; this change needs its upgrade first. The next online plan write upgrades it`;
}

function movedIntoReleaseCheck(before: readonly PhaseDoc[], after: readonly PhaseDoc[]): boolean {
  return after.filter(waitsForRelease).some((phase) =>
    phase.tasks.some(({ id, done }) => !done && before.some((old) => old.code && old.id !== phase.id && old.tasks.some((task) => task.id === id))));
}
