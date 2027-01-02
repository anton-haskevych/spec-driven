import { expect, test } from "bun:test";
import { continuePlan } from "../plan/ops/continue-branch";
import { prDocPath, questionDocPath, validateRecordDoc } from "../plan/kinds";
import { readWritablePlan } from "../plan/state-source";
import { prSyncPlan, readSpecPrDocs } from "../plan/pr-sync";
import { planWrites } from "../record/plan-writes";
import { viewWith, type RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { joinedDocs, noAncestor, phaseDoc, prDoc, questionDoc, task } from "./record-factories";
import { viewOf } from "./fake-record";

const spec = "checkout";
const cutFrom = "b".repeat(40);
const merged = { state: "merged", mergedSha: "a".repeat(40), number: 23 } as const;
const prior = prDoc({ ...merged, group: "default", branch: "feat/checkout", headRefOid: "c".repeat(40) });
const intent = { spec, cutFrom, isolated: true as const, shipAlone: ["F"] };
const answer = questionDoc({ id: "q26", about: "checkout#1", answer: { at: "2026-12-20T00:00:00Z", by: "owner", text: "One check only" } });
const path = (group: string) => prDocPath(spec, group);

function records() {
  const done = task({ id: "1.1", done: true, evidence: "landed" });
  return {
    ...joinedDocs(spec, [
      phaseDoc({ pr: "O", tasks: [done, task({ id: "1.2" })] }),
      phaseDoc({ id: "2", pr: "P" }),
      phaseDoc({ id: "3", pr: "F", tasks: [task({ id: "3.1", done: true })] }),
      phaseDoc({ id: "4", pr: "H", tasks: [task({ id: "4.1", done: true })] }),
    ], { layout: 4, planVersion: 80, ship: "hold-for-review" }),
    [questionDocPath(spec, "q26")]: answer,
    [path("default")]: prior,
    [path("F")]: prDoc({ ...merged, group: "F", number: 12 }),
    ...Object.fromEntries(["O", "P", "H"].map(group => [path(group), prDoc({ ...merged, group })])),
  };
}

function apply(view: RecordView, edit: RecordPlan) {
  const result = edit(view);
  if (!("ops" in result)) throw Error(JSON.stringify(result));
  const written = planWrites(view, result.ops, validateRecordDoc);
  if (written.kind !== "planned") throw Error(JSON.stringify(written));
  return viewWith(view, written.changes);
}

test("a new delivery keeps prior merges, phase progress, holds and the answered question", () => {
  const view = viewOf(records());
  const plan = readWritablePlan(view, spec)!;
  const next = apply(view, continuePlan(intent, plan, readSpecPrDocs(view, spec)));
  const current = readWritablePlan(next, spec)!;
  expect(current.phases).toEqual(plan.phases);
  expect(current.spec).toEqual({ ...plan.spec, specBranch: { isolated: true, cutFrom, shipAlone: ["F"] } });
  expect(next.doc(questionDocPath(spec, "q26"))).toEqual(answer);
  expect(next.doc(path("pr23"))).toEqual({ ...prior, group: "pr23" });
  for (const group of ["O", "P"]) expect(next.doc(path(group))).toEqual(prDoc({ group }));
  const branch = "crew/checkout-" + cutFrom.slice(0, 12);
  expect(next.doc(path("default"))).toEqual(prDoc({ group: "default", branch }));
  expect(prSyncPlan([{ spec, seen: { ...merged, branch: prior.branch } }], () => true)(next)).toEqual({ unchanged: true });
  // History stays: the filed PR seen again as reopened, and a new PR somebody opens from its old branch.
  expect(prSyncPlan([{ spec, seen: { number: 23, branch: prior.branch, state: "open" } }], noAncestor)(next)).toEqual({ unchanged: true });
  expect(prSyncPlan([{ spec, seen: { number: 25, branch: prior.branch, state: "open", headRefOid: prior.headRefOid } }], noAncestor)(next)).toHaveProperty("refused");
  const shipped = apply(next, prSyncPlan([{ spec, seen: { ...merged, branch, number: 24, mergedSha: "d".repeat(40) } }], noAncestor));
  expect(shipped.doc(path("O"))).toMatchObject({ state: "merged", number: 24 });
  for (const group of ["pr23", "F", "H"]) expect(shipped.doc(path(group))).toEqual(next.doc(path(group)));
});

test("a changed plan or existing delivery cannot be reset by a stale continuation", () => {
  const view = viewOf(records());
  const edit = continuePlan(intent, readWritablePlan(view, spec)!, readSpecPrDocs(view, spec));
  for (const change of [
    { [questionDocPath(spec, "q26")]: { ...answer, answer: undefined } },
    { [path("P")]: prDoc({ group: "P", number: 25, state: "open" }) },
  ]) {
    const moved = viewOf({ ...records(), ...change });
    expect(edit(moved)).toHaveProperty("refused");
    if (!change[questionDocPath(spec, "q26")])
      expect(continuePlan(intent, readWritablePlan(moved, spec)!, readSpecPrDocs(moved, spec))(moved)).toHaveProperty("refused");
  }
});

test("a live lane called pr23 keeps its name when PR #23 is filed, and the filed PR stays history", () => {
  const lane = phaseDoc({ id: "5", pr: "pr23" });
  const view = viewOf({ ...records(), ...joinedDocs(spec, [phaseDoc({ pr: "O" }), lane], { layout: 4, planVersion: 80 }), [path("pr23")]: prDoc({ ...merged, group: "pr23" }) });
  const next = apply(view, continuePlan({ ...intent, shipAlone: [] }, readWritablePlan(view, spec)!, readSpecPrDocs(view, spec)));
  expect(next.doc(path("pr23"))).toEqual(prDoc({ group: "pr23" }));
  expect(next.doc(path("pr23b"))).toEqual({ ...prior, group: "pr23b" });
  expect(readWritablePlan(next, spec)!.phases.find(({ id }) => id === "5")?.pr).toBe("pr23");
  expect(prSyncPlan([{ spec, seen: { ...merged, branch: prior.branch } }], () => true)(next)).toEqual({ unchanged: true });
  expect(prSyncPlan([{ spec, seen: { number: 25, branch: prior.branch, state: "open" } }], noAncestor)(next)).toHaveProperty("refused");
});

test("new work on a phase filed with a shipped PR is told to take a lane", () => {
  const view = viewOf({ ...records(), ...joinedDocs(spec, [phaseDoc({ pr: "pr12" }), phaseDoc({ id: "2", pr: "P" })], { layout: 4 }), [path("pr12")]: prDoc({ ...merged, group: "pr12", number: 12, branch: "crew/checkout-old" }) });
  expect(continuePlan({ ...intent, shipAlone: [] }, readWritablePlan(view, spec)!, readSpecPrDocs(view, spec))(view)).toEqual({ refused: expect.stringContaining("phase set checkout 1 --pr") });
});
