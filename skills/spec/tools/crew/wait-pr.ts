import { prClaimGroup } from "../claims/pr-claim";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { HOLD_LABEL } from "../pr/checks/rollup";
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

export function reviewFacts(world: DecisionInputs, specs: Set<string>) {
  const branches = new Set<string>();
  // A release waits for its PR also when it isn't labelled. While its worker is at work, the worker watches it.
  const released = new Set<number>();
  for (const spec of specs) {
    const layout = world.layouts.get(spec);
    if (layout) for (const group of deliveryGroups(layout)) branches.add(group.branch);
    for (const pr of world.plans?.prs(spec) ?? []) branches.add(pr.branch);
    const number = (world.plans?.published ?? world.plans)?.joined(spec)?.spec.release?.pr;
    const claimed = world.claims.some(({ claim }) => claim.spec === spec && prClaimGroup(claim.phase)?.toLowerCase() === DEFAULT_PR_GROUP);
    if (number !== undefined && !claimed) released.add(number);
  }
  const facts: Facts = new Map();
  for (const row of world.prs ?? []) {
    if (row.state === "OPEN" && (released.has(row.number) || (branches.has(row.branch) && row.labels?.includes(HOLD_LABEL))))
      facts.set(String(row.number), reviewOf(seenPull(row)));
  }
  return facts;
}
