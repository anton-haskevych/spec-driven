import { expect, test } from "bun:test";
import { deliveryOf, phaseMerged, withDelivery, type MergeEvidence } from "../plan/delivery-history";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PrDoc } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath, validateRecordDoc } from "../plan/kinds";
import { mergeProofPlan, owedMerges } from "../plan/merge-proof";
import { prSyncPlan } from "../plan/pr-sync";
import { planSourceOf } from "../plan/read-plans";
import { planWrites } from "../record/plan-writes";
import { mergePatch } from "../record/document";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";
import { specNode } from "./factories";
import { viewOf } from "./fake-record";

const work = "a".repeat(40);
const head = "b".repeat(40);
const fixed = "c".repeat(40);
const merged = "d".repeat(40);
const done = (id: string, extra = {}) => task({ id, done: true, evidence: `${work} on origin/feat/checkout-pr-a`, doneAt: "2026-12-20T09:00:00Z", ...extra });

// What each head contains, and what reached the default branch.
function evidence(contents: Record<string, string[]> = { [head]: [work] }, onMain = [merged], noCode: string[] = []): MergeEvidence {
  return {
    onDefault: (sha) => (onMain.includes(sha) ? "yes" : "no"),
    inHead: (sha, pr) => (sha === pr.head || contents[pr.head]?.includes(sha) ? "yes" : contents[pr.head] ? "no" : "unknown"),
    addsNoCode: (sha) => noCode.includes(sha) ? "yes" : "no",
  };
}

const producer = (tasks = [done("1.1"), done("1.2")]) => phaseDoc({ id: "1", pr: "A", tasks });
const submitted = (phases = [producer()]): PrDoc =>
  withDelivery(prDoc({ number: 7, state: "open", headRefOid: head }), deliveryOf(phases, { number: 7, head, base: "main" }, evidence()));

function prove(phases: PhaseDoc[], docs: PrDoc[], facts = evidence()) {
  const view = viewOf({ ...joinedDocs("checkout", phases, { layout: 5 }), ...Object.fromEntries(docs.map((doc) => [prDocPath("checkout", doc.group), doc])) });
  const plan = mergeProofPlan([{ spec: "checkout", number: 7 }], facts)(view);
  const ops = "ops" in plan ? plan.ops : [];
  expect(planWrites(view, ops, validateRecordDoc).kind).toBe("planned");
  return phases.map((phase) => {
    const op = ops.find(({ path }) => path === phaseDocPath("checkout", phase.id));
    return op?.op === "update" ? mergePatch(phase, op.patch) as PhaseDoc : phase;
  });
}

const landed = (doc: PrDoc, overrides: Partial<PrDoc> = {}): PrDoc => ({ ...doc, state: "merged", mergedSha: merged, ...overrides });

test("a squash merge of the submitted head proves exactly the submitted tasks", () => {
  const [phase] = prove([producer()], [landed(submitted())]);
  expect(phase?.merges).toEqual([{ number: 7, head, mergedSha: merged, tasks: ["1.1", "1.2"] }]);
  expect(phase && phaseMerged(phase)).toBe(true);
});

test("work added after the submission is not covered by its merge", () => {
  const [phase] = prove([producer([done("1.1"), done("1.2"), done("1.3", { evidence: `${fixed} on origin/feat/checkout-pr-a` })])], [landed(submitted())]);
  expect(phase?.merges).toHaveLength(1);
  expect(phase && phaseMerged(phase)).toBe(false);
});

test("a green PR, a merge outside the default branch and a rewritten head prove nothing", () => {
  expect(prove([producer()], [{ ...submitted(), state: "green" }])[0]?.merges).toBeUndefined();
  expect(prove([producer()], [landed(submitted())], evidence(undefined, []))[0]?.merges).toBeUndefined();
  expect(prove([producer()], [landed(submitted(), { headRefOid: fixed })], evidence({ [fixed]: [] }))[0]?.merges).toBeUndefined();
  expect(prove([producer()], [landed(submitted(), { headRefOid: fixed })], evidence({}))[0]?.merges).toBeUndefined();
});

test("a fix pushed during review keeps the proof while the head still holds the work", () => {
  expect(prove([producer()], [landed(submitted(), { headRefOid: fixed })], evidence({ [fixed]: [work] }))[0]?.merges).toMatchObject([{ head: fixed }]);
});

test("an unfinished phase in the same group is not part of the delivery", () => {
  const open = phaseDoc({ id: "2", pr: "A", tasks: [done("2.1"), task({ id: "2.2" })] });
  expect(submitted([producer(), open]).delivery?.phases.map(({ id }) => id)).toEqual(["1"]);
});

test("a merge recorded without membership counts every sent commit in its head, however late it was ticked", () => {
  const doc = landed(prDoc({ number: 7, headRefOid: head, mergedAt: "2026-12-19" })), late = `${fixed} on origin/feat/checkout-pr-a`;
  const tasks = [done("1.1"), done("1.2", { unpushed: true }), done("1.3", { evidence: late })];
  expect(prove([producer(tasks)], [doc])[0]?.merges).toMatchObject([{ tasks: ["1.1"] }]);
  expect(prove([producer(tasks)], [doc], evidence(undefined, undefined, [fixed]))[0]?.merges, "ticked at the commit that restarted the branch").toMatchObject([{ tasks: ["1.1", "1.3"] }]);
});

test("a membership left behind by another PR number is ignored and then dropped", () => {
  const reused = { ...submitted(), number: 9, state: "merged" as const, mergedSha: merged };
  const view = viewOf({ ...joinedDocs("checkout", [producer()]), [prDocPath("checkout", "A")]: reused });
  expect(mergeProofPlan([{ spec: "checkout", number: 9 }], evidence({ [head]: [] }))(view)).toEqual({ unchanged: true });
  const next = prSyncPlan([{ spec: "checkout", seen: { number: 11, branch: reused.branch, state: "open", headRefOid: fixed } }], () => false)(view);
  expect("ops" in next && next.ops[0]).not.toHaveProperty("doc.delivery");
});

test("an open phase of another spec asks for the proof an older plugin didn't write, once", () => {
  const consumer = phaseDoc({ id: "4", needsMerged: ["checkout#1"] });
  const board = (phase: PhaseDoc) => {
    const view = viewOf({ ...joinedDocs("checkout", [phase], { layout: 4 }), ...joinedDocs("billing", [consumer], { layout: 5 }), [prDocPath("checkout", "A")]: landed(submitted()) });
    const plans = planSourceOf({ kind: "read", view, live: true });
    const folders = ["checkout", "billing"].map((name) => ({ name, dir: `/nowhere/${name}` }));
    const states = new Map(folders.map((folder) => [folder.name, plans.state(folder)]));
    const nodes = new Map(folders.map((spec) => [spec.name, specNode({ spec, phases: plans.marks(spec.name) ?? [] })]));
    return owedMerges({ states, nodes, joined: plans.joined, specPrs: plans.specPrs }, () => evidence());
  };
  expect(board(producer())).toEqual([{ spec: "checkout", number: 7, phases: ["1"] }]);
  const [proven] = prove([producer()], [landed(submitted())]);
  expect(proven && board(proven)).toEqual([]);
});

test("a deploy waiter alone gets proof for a ticked producer without saved delivery", () => {
  const view = viewOf({ ...joinedDocs("checkout", [producer()], { layout: 4 }),
    ...joinedDocs("billing", [phaseDoc({ needsDeployed: ["checkout#1"] })], { layout: 4 }),
    [prDocPath("checkout", "A")]: landed(prDoc({ number: 7, headRefOid: head })) });
  const plans = planSourceOf({ kind: "read", view, live: true });
  const states = new Map(["checkout", "billing"].map(name => [name, plans.state({ name, dir: "/nowhere" })]));
  expect(owedMerges({ states, nodes: new Map(), joined: plans.joined, specPrs: plans.specPrs }, () => evidence())).toMatchObject([{ spec: "checkout", number: 7, phases: ["1"] }]);
});

test("a finished spec that nobody waits for is asked about only when a late tick makes its shipped work look new", () => {
  const owed = (mergedAt: string) => {
    const view = viewOf({ ...joinedDocs("checkout", [producer()], { layout: 2 }), [prDocPath("checkout", "A")]: landed(prDoc({ number: 7, headRefOid: head, mergedAt })) });
    const plans = planSourceOf({ kind: "read", view, live: true });
    return owedMerges({ states: new Map([["checkout", plans.state({ name: "checkout", dir: "/nowhere" })]]), nodes: new Map(), joined: plans.joined, specPrs: plans.specPrs }, () => evidence());
  };
  expect([owed("2026-12-20"), owed("2026-12-18")]).toEqual([[], [{ spec: "checkout", number: 7, phases: ["1"] }]]);
});

test("a reviewed follow-up check leaves its producer merged, a bare late code tick still waits", () => {
  const [built] = prove([producer()], [landed(submitted())]);
  const checked = done("1.3", { text: "Check installed version", doneAt: "2026-12-23T00:00:00Z", evidence: "installed" });
  const followUp = phaseDoc({ id: "2", code: false, needsMerged: ["1"], tasks: [checked] });
  expect(phaseMerged(built!)).toBeTrue();
  expect(phaseMerged(followUp)).toBeTrue();
  expect(phaseMerged({ ...built!, tasks: [...built!.tasks, checked] })).toBeFalse();
  expect(phaseMerged({ ...built!, tasks: [...built!.tasks, { ...checked, gate: true }] })).toBeTrue();
  const changed = producer([done("1.1"), done("1.2", { evidence: "installed" })]);
  const [stale] = prove([changed], [landed(submitted())]);
  expect(phaseMerged(stale!)).toBeFalse();
});
