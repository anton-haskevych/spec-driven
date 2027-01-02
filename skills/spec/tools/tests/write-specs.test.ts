import { expect, test } from "bun:test";
import { phaseDocPath } from "../plan/kinds";
import { PLAN_OPS } from "../plan/pr-sync-send";
import { withoutRefused, writeSpecs } from "../plan/write-specs";
import type { RecordPlan } from "../record/write";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";

const names = ["bad", "refused", "fine", "large"];
const docs = Object.assign({}, ...names.map((name) => joinedDocs(name, [phaseDoc()], { layout: 4 })));
const titled = (spec: string, title: unknown) => ({ op: "update", path: phaseDocPath(spec, "1"), patch: { title } }) as const;
const plans: Record<string, RecordPlan> = {
  bad: () => ({ ops: [titled("bad", 7)] }),
  refused: () => ({ refused: "not now" }),
  fine: () => ({ ops: [titled("fine", "New")], message: "record: fine" }),
  large: () => ({ ops: Array.from({ length: PLAN_OPS }, (_, n) => ({ op: "create", path: `specs/large/phases/n${n}.json`, doc: phaseDoc({ id: `n${n}` }) })) }),
};

test("what the board wouldn't take of one spec is left out with its reason, and the rest lands in one write", async () => {
  const record = fakeRecord();
  seedRecord(record, docs);
  const before = record.commits.size;
  const { why, specs } = await writeSpecs(record, names, (spec) => plans[spec]!);
  expect(why).toBeUndefined();
  expect([...specs.keys()].toSorted()).toEqual(["bad", "large", "refused"]);
  expect(specs.get("refused")).toBe("not now");
  expect(docOf(record, phaseDocPath("fine", "1"))).toHaveProperty("title", "New");
  expect(docOf(record, phaseDocPath("bad", "1"))).toEqual(docs[phaseDocPath("bad", "1")]);
  expect(record.commits.size).toBe(before + 1);
});

test("one plan for all specs leaves out the one that doesn't fit", () => {
  const left = new Map<string, string>();
  const planned = withoutRefused(() => ({ ops: [titled("bad", 7), titled("fine", "New")] }), left)(viewOf(docs));
  expect(planned).toMatchObject({ ops: [titled("fine", "New")] });
  expect([...left.keys()]).toEqual(["bad"]);
});
