import { expect, test } from "bun:test";
import { changePlanners } from "../plan/intents";
import { prDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { prSyncPlan } from "../plan/pr-sync";
import { LIVE_LAYOUT, META_PATH } from "../record/layout";
import { readWritablePlan } from "../plan/state-source";
import { writeRecord, type RecordPlan } from "../record/write";
import { docOf, fakeRecord, seedRecord, viewOfTexts, viewOf } from "./fake-record";
import { joinedDocs, noAncestor, phaseDoc, prDoc, releaseRequest, task } from "./record-factories";

const phase = phaseDoc({ pr: "A", tasks: [task({ done: true })] });
const board = (layout: number, extra = {}) => viewOf({ ...joinedDocs("x", [phase], { layout, ...extra }),
  [prDocPath("x", "A")]: prDoc({ number: 7, state: "open" }) });

test("the merge protects only the tracked spec and never skips an upgrade or active release handoff", () => {
  const seen = { number: 7, state: "merged" as const, branch: prDoc().branch, mergedSha: "a".repeat(40) };
  const result = (layout: number, extra = {}) => prSyncPlan([{ spec: "x", seen }], noAncestor)(board(layout, extra));
  expect(result(4)).toMatchObject({ ops: [expect.anything(), { path: specDocPath("x"), patch: { layout: LIVE_LAYOUT } }] });
  for (const r of [result(3), result(4, { status: "done" }), result(4, { release: releaseRequest() })])
    expect("ops" in r && r.ops).toHaveLength(1);
});

test("a current sender refuses ambiguous old completion and deployment against protected work", () => {
  const status = { spec: "x", key: "status", value: "done" };
  const view = board(LIVE_LAYOUT);
  expect(changePlanners.field!(status)?.(view)).toHaveProperty("refused");
  expect(changePlanners.deployed!({ spec: "x", phase: "1", day: "2026-12-01" })?.(view)).toHaveProperty("refused");
  expect(changePlanners["explicit-status"]!(status)?.(view)).toHaveProperty("ops");
  expect(changePlanners.field!(status)?.(board(4))).toHaveProperty("ops");
});

test("a past merge on a reused branch leaves the new work on its original layout", () => {
  const seen = { number: 6, state: "merged" as const, branch: prDoc().branch, mergedSha: "a".repeat(40) };
  expect(prSyncPlan([{ spec: "x", seen }], noAncestor)(board(4))).toEqual({ unchanged: true });
});

test("a proof conversion and a later tracked merge raise only their own writer floors", async () => {
  const record = fakeRecord();
  const meta = { layout: 7, extra: "keep" };
  const setup = phaseDoc({ code: false, work: "setup" });
  const ready = phaseDoc({ id: "2", work: "code", pr: "A", tasks: [task({ id: "2.1", done: true })] });
  seedRecord(record, { [META_PATH]: meta, ...joinedDocs("x", [setup, ready], { layout: 4 }),
    [prDocPath("x", "A")]: prDoc({ number: 7, state: "open" }), ...joinedDocs("other", [setup], { layout: 4 }) });
  const view = () => viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! });
  const save = async (plan: RecordPlan) => expect((await writeRecord(record, plan, { validate: validateRecordDoc })).kind).toBe("landed");
  const set = (work: string) => changePlanners.setWork!({ spec: "x", phase: "1", fields: { work } })!;
  await save(set("design"));
  expect(readWritablePlan(view(), "x")!.spec.layout).toBe(4);
  await save(set("code"));
  expect(readWritablePlan(view(), "x")!.spec.layout).toBe(7);
  const done = { spec: "x", key: "status", value: "done" };
  const deployed = { spec: "x", phase: "2", day: "2026-12-01" };
  expect(changePlanners.field!(done)?.(view())).toHaveProperty("ops");
  expect(changePlanners.deployed!(deployed)?.(view())).toHaveProperty("ops");
  await save(prSyncPlan([{ spec: "x", seen: { number: 7, state: "merged", branch: prDoc().branch, mergedSha: "a".repeat(40) } }], noAncestor));
  expect(readWritablePlan(view(), "x")!.spec.layout).toBe(8);
  expect(changePlanners.field!(done)?.(view())).toHaveProperty("refused");
  expect(changePlanners.deployed!(deployed)?.(view())).toHaveProperty("refused");
  await save(changePlanners.field!({ spec: "other", key: "owner", value: "Lee" })!);
  expect(readWritablePlan(view(), "other")!.spec).toMatchObject({ layout: 4, owner: "Lee" });
  expect(docOf(record, META_PATH)).toEqual(meta);
});
