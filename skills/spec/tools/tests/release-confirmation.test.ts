import { expect, test } from "bun:test";
import { releaseCoverage } from "../plan/ops/confirm-release";
import { changePlanners } from "../plan/intents";
import { phaseDocPath } from "../plan/kinds";
import { readWritablePlan } from "../plan/state-source";
import { planWrites } from "../record/plan-writes";
import { viewWith } from "../record/view";
import { validateRecordDoc } from "../plan/kinds";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";

const first = { number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] };
const second = { number: 2, head: "c".repeat(40), mergedSha: "d".repeat(40), tasks: ["1.2"] };
const phase = phaseDoc({ tasks: ["1.1", "1.2"].map(id => task({ id, done: true })), merges: [first, second] });
const board = (patch = {}) => viewOf(joinedDocs("x", [{ ...phase, ...patch }], { layout: 4 }));
const intent = { spec: "x", phase: "1", day: "2026-12-26", coverage: releaseCoverage(phase) };
const replay = (patch = {}) => changePlanners["confirm-release"]!({ ...intent, ...patch })!;

test("a queued manual confirmation covers only the phase seen by its author", () => {
  expect(replay()(board())).toMatchObject({ ops: [{ path: phaseDocPath("x", "1"), patch: { deployed: intent.day } }] });
  expect(replay()(board({ merges: [first] }))).toHaveProperty("refused");
  expect(replay()(board({ tasks: [...phase.tasks, task({ id: "1.3", done: true })] }))).toHaveProperty("refused");
});

test("a passed gate follows its verified PR and SHA through a record reread", () => {
  const gate = { gate: "publish", pr: "2", merge: second.mergedSha };
  expect(replay({ ...gate, pr: "1" })(board())).toHaveProperty("refused");
  const result = replay(gate)(board());
  if (!("ops" in result)) throw Error("gate evidence missing");
  const saved = planWrites(board(), result.ops, validateRecordDoc);
  if (saved.kind !== "planned") throw Error("invalid gate evidence");
  const after = readWritablePlan(viewWith(board(), saved.changes), "x")!.phases[0]!;
  expect(after.merges).toEqual([first, { ...second, passedGate: "publish" }]);
  expect(after.deployed).toBeUndefined();
});

test("one gate covers the same PR and merge even when its task proofs arrived in parts", () => {
  const merges = [first, { ...first, tasks: ["1.2"] }];
  const view = board({ merges });
  const result = replay({ gate: "publish", pr: "1", merge: first.mergedSha, coverage: releaseCoverage({ ...phase, merges }) })(view);
  if (!("ops" in result)) throw Error("gate evidence missing");
  const saved = planWrites(view, result.ops, validateRecordDoc);
  if (saved.kind !== "planned") throw Error("invalid gate evidence");
  const after = readWritablePlan(viewWith(view, saved.changes), "x")!.phases[0]!;
  expect(after.merges?.map(m => m.passedGate)).toEqual(["publish", "publish"]);
});
