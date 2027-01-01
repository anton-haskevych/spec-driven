import { expect, test } from "bun:test";
import { phaseCommits } from "../crew/read-landed-work";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

const ENDED = "2026-12-20T11:00:00Z";

// Whether nobody has to look for the commits of phase 1, which was finished at this time in group A.
function isShipped(doneAt: string, docs: PrDoc[], spec: Partial<SpecDoc> = {}) {
  const phase = phaseDoc({ id: "1", pr: "A", tasks: [task({ id: "1.1", done: true, doneAt, evidence: "0651e4e on origin/feat/checkout-pr-a" })] });
  const view = viewOf({ ...joinedDocs("checkout", [phase], { layout: 5, ...spec }), ...Object.fromEntries(docs.map((doc) => [prDocPath("checkout", doc.group), doc])) });
  const plans = planSourceOf({ kind: "read", live: true, view }, 0, () => new Map([[7, ENDED]])), state = plans.state({ name: "checkout", dir: "/nowhere" });
  const world = { plans, states: new Map([["checkout", state]]), layouts: new Map([["checkout", specLayout(state, plans.joined("checkout")?.spec.specBranch)]]) };
  return phaseCommits(world, { spec: "checkout", phase: "1" }, undefined)?.shipped;
}

const BEFORE = "2026-12-20T10:00:00Z", AFTER = "2026-12-20T12:00:00Z";
const merged = prDoc({ number: 7, state: "merged", mergedSha: "m1" }), shared = prDoc({ ...merged, group: "default", branch: "feat/checkout", headRefOid: "h1" });

test("work that came after its group's PR has to land, and what the PR may have carried hasn't", () => {
  expect([isShipped(BEFORE, [merged]), isShipped(AFTER, [merged])]).toEqual([true, false]);
});

test("a lane that a final PR shipped stays shipped after its branch is gone", () => {
  expect(isShipped(BEFORE, [merged, shared])).toBe(true);
});

test("the shared branch's own PR answers for all of its lanes", () => {
  expect(isShipped(AFTER, [shared, prDoc()], { specBranch: { cutFrom: "c0", shipAlone: [] } })).toBe(true);
});
