import { prClaimGroup } from "../claims/pr-claim";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { SeenPull } from "../pr/pull-event-rules";
import { seenPull } from "../pr/seen-pulls";
import { deliveryGroups } from "./completion";
import type { DecisionInputs } from "./wait-scope";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";

// Any of these can mean that a person decided something about a PR.
export function reviewOf({ branch, headRefOid, state, draft, review, reviewIds, held }: SeenPull) {
  return digest([branch, headRefOid, state, draft, review, reviewIds, held]);
}

// The PRs whose review a crew waits for: held ones of its branches, and the one of its release.
export interface AwaitedPulls { branches: string[]; released: number[] }

export function awaitedPulls(world: DecisionInputs, specs: ReadonlySet<string>): AwaitedPulls {
  const branches = new Set<string>();
  // A release waits for its PR also when it isn't labelled. While its worker is at work, the worker watches it.
  const released: number[] = [];
  for (const spec of specs) {
    const layout = world.layouts.get(spec);
    if (layout) for (const group of deliveryGroups(layout)) branches.add(group.branch);
    for (const pr of world.plans?.prs(spec) ?? []) branches.add(pr.branch);
    const number = (world.plans?.published ?? world.plans)?.joined(spec)?.spec.release?.pr;
    const claimed = world.claims.some(({ claim }) => claim.spec === spec && prClaimGroup(claim.phase)?.toLowerCase() === DEFAULT_PR_GROUP);
    if (number !== undefined && !claimed) released.push(number);
  }
  return { branches: [...branches], released };
}

export const isAwaited = ({ branches, released }: AwaitedPulls, { number, state, branch, held }: SeenPull): boolean =>
  state === "OPEN" && (released.includes(number) || (held && branches.includes(branch)));

export function reviewFacts(prs: DecisionInputs["prs"], awaited: AwaitedPulls): Facts {
  const seen = (prs ?? []).map(seenPull).filter((pull) => isAwaited(awaited, pull));
  return new Map(seen.map((pull) => [String(pull.number), reviewOf(pull)]));
}
