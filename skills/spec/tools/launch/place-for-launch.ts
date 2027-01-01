import { prClaimId } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { NOT_CHECKED, NOT_UP_TO_DATE } from "../trees/freshness";
import type { Placement, PlaceOptions } from "../trees/place";

export type PlaceFn = (spec: string, phase: string, options: PlaceOptions) => Promise<Result<Placement>>;

export interface LaunchPlace {
  subCommand: string;
  spec: string;
  target: string;
  // The crew's runner: an execute launch of a spec owned by someone else is refused.
  onlyFor?: string;
}

// execute gets the tree placement picks; babysit gets the group's existing tree (the PR's code lives
// there) and never a fresh one, except the final PR's, which placement cuts or takes over on feat/<spec>. Babysit is
// never gated: it follows a PR this crew's own worker made.
// A busy tree launches nothing.
export async function placeForLaunch({ subCommand, spec, target, onlyFor }: LaunchPlace, place: PlaceFn): Promise<Result<Placement>> {
  const placed = subCommand === "babysit" ? await place(spec, prClaimId(target), { existingOnly: true }) : await place(spec, target, onlyFor === undefined ? {} : { onlyFor });
  if (!placed.ok) return placed;
  if (placed.value.kind === "busy") return { ok: false, reason: `${placed.value.path} is busy, ${placed.value.holder}; not launched` };
  return placed;
}

// What its folder lacks, of what placement printed.
export const staleLine = (renderedPlacement = ""): string | undefined =>
  renderedPlacement.split("\n").find((line) => line.startsWith(NOT_UP_TO_DATE) || line.startsWith(NOT_CHECKED));

// The worker's own placement sees its tree as existing, so a fresh tree's setup lines reach it only
// through the brief. So does what its folder lacks: it can't look at origin before it starts.
export function freshTreeNotes(renderedPlacement: string): string[] {
  return renderedPlacement.split("\n").filter((line) => ["Setup failed:", "Fresh tree:", NOT_UP_TO_DATE, NOT_CHECKED].some((start) => line.startsWith(start)));
}
