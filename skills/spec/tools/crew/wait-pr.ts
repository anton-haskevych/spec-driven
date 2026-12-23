import type { AsyncRunner } from "../core/run";
import { HOLD_LABEL, type PrRow } from "../pr/checks/rollup";
import { observePrs } from "../pr/observe";
import { deliveryGroups } from "./completion";
import type { DecisionInputs } from "./wait-scope";
import { digest, type Facts } from "./wait-state";

function review(row: Omit<PrRow, "checks">) {
  return digest([row.branch, row.headRefOid, row.state, row.draft, row.review, row.reviewIds, !!row.labels?.includes(HOLD_LABEL)]);
}

export function reviewFacts(world: DecisionInputs, specs: Set<string>) {
  const branches = new Set<string>();
  for (const spec of specs) {
    const layout = world.layouts.get(spec);
    if (layout) for (const group of deliveryGroups(layout)) branches.add(group.branch);
    for (const pr of world.plans?.prs(spec) ?? []) branches.add(pr.branch);
  }
  const facts: Facts = new Map();
  for (const row of world.prs ?? []) {
    if (row.state === "OPEN" && branches.has(row.branch) && row.labels?.includes(HOLD_LABEL))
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
