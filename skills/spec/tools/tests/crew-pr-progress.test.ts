import { afterEach, beforeEach, expect, test } from "bun:test";
import { prBlock, reviewHold } from "./support/crew/pr-progress";
import { validReservation } from "../crew/worker-ownership";
import { openForMerge, reviewedGreen } from "../launch/interactive-merge";
import { heldCrew } from "./crew-held-pr-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-pr-policy-"); });
afterEach(() => tree.cleanup());

async function approved() {
  const f = await heldCrew(tree, null);
  f.handle.reservation.heldPr!.auto = f.checkout.auto = "merge";
  Object.assign(f.row, { review: "approved", labels: [] });
  Object.assign(f.pr, { labels: [], review: "approved", reviewedHead: f.head, checksHead: f.head,
    reviewThreads: { total: 1, unresolved: 0, outdatedUnresolved: 0 }, external: [] });
  return f;
}

test("current approval cannot cover changed checks, a different base, or unresolved outdated reviews", async () => {
  const { sample, handle, pr, base, head, branch } = await approved();
  const target = { commit: head, branch, prNumber: 13 };
  const pin = { base, target, external: [] };
  expect(reviewHold(sample, handle)).toBeUndefined();
  expect(openForMerge(pin, pr)).toBeTrue();
  expect(openForMerge(pin, { ...pr, baseRefOid: head })).toBeFalse();
  expect(reviewedGreen(pin, { ...pr, checksHead: base.head })).toBeFalse();
  expect(reviewedGreen(pin, { ...pr, reviewedHead: base.head })).toBeFalse();
  pr.reviewThreads!.outdatedUnresolved = 1;
  expect(reviewHold(sample, handle)).toContain("unresolved");
  expect(openForMerge(pin, pr)).toBeFalse();
});

test("standing policy, a fresh board and a running crew remain required", async () => {
  const { sample, handle, row, base } = await approved();
  const hold = () => reviewHold(sample, handle);
  sample.projectShip = "hold-for-review";
  expect(hold()).toContain("ship");
  sample.projectShip = "auto";
  sample.state = "paused";
  expect(hold()).toContain("paused");
  sample.state = "running";
  sample.run.unanswered.push({ id: "q1", spec: "alpha", phase: "1" });
  expect(hold()).toContain("unanswered");
  row.headRefOid = base.head;
  expect(prBlock(sample.inputs, handle)).toContain("head");
});

test("legacy holds remain readable and incomplete auto reservations are rejected", async () => {
  const { handle: { reservation } } = await approved();
  const check = (changes: object) => validReservation({ ...reservation, heldPr: { ...reservation.heldPr, ...changes } });
  expect(check({})).toBeTrue();
  expect(check({ auto: undefined })).toBeTrue();
  expect(check({ auto: true })).toBeFalse();
  expect(check({ auto: "rebase" })).toBeFalse();
  expect(check({ deployGate: undefined })).toBeFalse();
  expect(check({ baseHead: undefined })).toBeFalse();
});
