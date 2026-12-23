import { prClaimGroup } from "../claims/pr-claim";
import type { AsyncRunner } from "../core/run";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { HOLD_LABEL, type PrRow } from "../pr/checks/rollup";
import { observePrs } from "../pr/observe";
import { deliveryGroups } from "./completion";
import type { DecisionInputs } from "./wait-scope";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";

function review(row: Omit<PrRow, "checks">) {
  return digest([row.branch, row.headRefOid, row.state, row.draft, row.review, row.reviewIds, !!row.labels?.includes(HOLD_LABEL)]);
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
      facts.set(String(row.number), review(row));
  }
  return facts;
}

export async function reviewChange(before: Facts, cwd: string, runner: AsyncRunner) {
  const watched = [...before].map(([number, version]) => {
    if (!/^[1-9]\d*$/.test(number)) throw Error("invalid watched PR");
    return { number: Number(number), version };
  });
  const seen = await observePrs(runner, cwd, watched.map(({ number }) => number));
  for (const { number, version } of watched) {
    const now = seen.get(number);
    if (now?.kind !== "read") throw Error("cannot verify PR #" + number + (now?.kind === "unknown" ? " (" + now.reason + ")" : ""));
    if (review(now.pr) !== version) return "PR #" + number + " review changed";
  }
}
