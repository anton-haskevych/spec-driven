import { parseJson } from "../core/json";
import { isRecord } from "../core/frontmatter";
import type { Runner } from "../core/run";
import { GH_TIMEOUT_MS, REVIEW_FIELDS } from "../pr/gh-lists";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { HOLD_LABEL } from "../pr/actions/hold";
import { deliveryGroups } from "./completion";
import type { DecisionInputs } from "./wait-scope";
import { digest, type Facts } from "./wait-state";

function review(row: PrRow) {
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

export function reviewChange(before: Facts, cwd: string, runner: Runner) {
  for (const [number, version] of before) {
    if (!/^[1-9]\d*$/.test(number)) throw Error("invalid watched PR");
    const result = runner.run(["gh", "pr", "view", number, "--json", REVIEW_FIELDS + ",state"], { cwd, timeoutMs: GH_TIMEOUT_MS });
    const raw = result.code === 0 && parseJson(result.stdout);
    const row = isRecord(raw) && toPrRows(raw.state === "OPEN" ? [raw] : [], [raw], [])[0];
    if (!row || String(row.number) !== number) throw Error("cannot verify PR #" + number);
    if (review(row) !== version) return "PR #" + number + " review changed";
  }
}
