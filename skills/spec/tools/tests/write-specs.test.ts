import { expect, test } from "bun:test";
import { phaseDocPath } from "../plan/kinds";
import { PLAN_OPS } from "../plan/pr-sync-send";
import { nothingLeft, withoutRefused, writeSpecs } from "../plan/write-specs";
import type { RecordPlan } from "../record/write";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";

const names = ["bad", "refused", "waiting", "fine", "large"];
const docs = Object.assign({}, ...names.map((name) => joinedDocs(name, [phaseDoc()], { layout: 4 })));
const titled = (spec: string, title: unknown) => ({ op: "update", path: phaseDocPath(spec, "1"), patch: { title } }) as const;
const plans: Record<string, RecordPlan> = {
  bad: () => ({ ops: [titled("bad", 7)] }),
  refused: () => ({ refused: "not now" }),
  waiting: () => ({ refused: "something comes first", waits: true }),
  fine: () => ({ ops: [titled("fine", "New")], message: "record: fine" }),
  large: () => ({ ops: Array.from({ length: PLAN_OPS }, (_, n) => ({ op: "create", path: `specs/large/phases/n${n}.json`, doc: phaseDoc({ id: `n${n}` }) })) }),
};

test("what the board wouldn't take of one spec is left out with its reason, and the rest lands in one write", async () => {
  const record = fakeRecord();
  seedRecord(record, docs);
  const before = record.commits.size;
  const { why, refused, later } = await writeSpecs(record, names, (spec) => plans[spec]!);
  expect(why).toBeUndefined();
  expect([...refused.keys()].toSorted()).toEqual(["bad", "refused"]);
  expect(refused.get("refused")).toBe("not now");
  expect([...later.keys()].toSorted(), "nothing is wrong with these").toEqual(["large", "waiting"]);
  expect(docOf(record, phaseDocPath("fine", "1"))).toHaveProperty("title", "New");
  expect(docOf(record, phaseDocPath("bad", "1"))).toEqual(docs[phaseDocPath("bad", "1")]);
  expect(record.commits.size).toBe(before + 1);
});

test("one plan for all specs leaves out the one that doesn't fit", () => {
  const left = nothingLeft();
  const planned = withoutRefused(() => ({ ops: [titled("bad", 7), titled("fine", "New")] }), left)(viewOf(docs));
  expect(planned).toMatchObject({ ops: [titled("fine", "New")] });
  expect([...left.refused.keys()]).toEqual(["bad"]);
});

test("a write that fails as a whole failed for each spec in it, and for none when origin is silent", async () => {
  const record = fakeRecord();
  seedRecord(record, docs);
  record.offline = true;
  expect(await writeSpecs(record, ["fine"], (spec) => plans[spec]!)).toMatchObject({ why: "origin unreachable", refused: new Map() });
  record.offline = false;
  record.push = () => ({ kind: "failed", reason: "declined by a hook" });
  expect(await writeSpecs(record, ["fine"], (spec) => plans[spec]!)).toMatchObject({ refused: new Map([["fine", "declined by a hook"]]) });
});
