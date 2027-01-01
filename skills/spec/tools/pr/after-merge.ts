import type { Git } from "../core/git";
import type { SpecFolder } from "../core/spec-folders";
import type { SpecState } from "../core/spec-state";
import { previousDelivery, type DeliveryGap } from "../plan/previous-delivery";
import type { PlanSource } from "../plan/read-plans";
import { specLayout, type SpecLayout } from "./groups";
import { placeOf, type PhasePlace } from "./phase-place";

// Where the work of a phase goes on once the PR of its branch is merged. Only the layout decides which branch a phase has, so
// nobody has to be asked for one.
export type AfterMerge =
  // The same branch, from main. Placing the phase does it.
  | { kind: "starts again" }
  // `crew continue` cuts the next shared branch, and placing changes nothing until then.
  | { kind: "next crew branch" }
  | { kind: "elsewhere"; branch: string }
  // It was about that PR alone.
  | { kind: "over" };

interface Merged {
  // The one whose PR is merged.
  branch: string;
  place: Pick<PhasePlace, "name" | "base" | "prGroup">;
  layout: SpecLayout | undefined;
  // Recording the merge takes the shared branch out of the layout. Until the next one is cut only this knows of it.
  gap: () => Pick<DeliveryGap, "branch" | "groups"> | undefined;
}

export function afterMerge({ branch, place, layout, gap }: Merged): AfterMerge {
  if (branch === layout?.finalPr?.head) return { kind: "next crew branch" };
  if (branch !== place.name.branch) return { kind: "elsewhere", branch: place.name.branch };
  if (place.base.kind === "spec-branch") return { kind: "next crew branch" };
  const open = gap();
  const isShared = open && (branch === open.branch || (place.prGroup !== undefined && open.groups.has(place.prGroup)));
  return { kind: isShared ? "next crew branch" : "starts again" };
}

export function afterMergeOf(git: Git, plans: PlanSource, spec: SpecFolder, phase: string, branch: string): AfterMerge {
  const state: SpecState = plans.state(spec), picked = state.phases.find(({ id }) => id === phase);
  if (!picked) return { kind: "over" };
  const layout = specLayout(state, plans.joined(spec.name)?.spec.specBranch);
  return afterMerge({ branch, layout, place: placeOf(state, layout, picked), gap: () => previousDelivery(git, plans, spec.name).gap });
}
