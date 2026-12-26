import { expect, test } from "bun:test";
import { releaseCandidates } from "../plan/live-candidates";
import { phaseDocPath } from "../plan/kinds";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";

const first = { number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] };
const second = { number: 2, head: "c".repeat(40), mergedSha: "d".repeat(40), tasks: ["1.2"] };
const tasks = ["1.1", "1.2"].map(id => task({ id, done: true, evidence: "abcdef0" }));
const phase = phaseDoc({ tasks, merges: [first, second] });
const docs = (changes = {}, spec = {}) => joinedDocs("x", [{ ...phase, ...changes }], { layout: 4, ...spec });

test("all contributing merges of an open joined phase survive group reuse", () => {
  expect(releaseCandidates(viewOf(docs()))).toMatchObject([{ spec: "x", phase: "1", merges: [first, second] }]);
  for (const status of ["done", "good-enough", "paused", "abandoned", "custom"])
    expect(releaseCandidates(viewOf(docs({}, { status })))).toEqual([]);
});

test("incomplete plans, ambiguous coverage and unfinished or marked work never qualify", () => {
  for (const changes of [
    { code: false }, { retired: { reason: "gone" } }, { tasks: [] }, { deployed: "2026-12-01" },
    { tasks: [...tasks, task({ id: "1.3" })] }, { tasks: tasks.map(t => ({ ...t, unpushed: true })) },
    { merges: [first] }, { merges: [{ ...first, mergedSha: "bad" }, second] }, { merges: [first, { ...second, tasks: ["1.3"] }] },
  ]) expect(releaseCandidates(viewOf(docs(changes)))).toEqual([]);
  expect(releaseCandidates(viewOf({ ...docs({}, { phases: ["1", "2"] }), [phaseDocPath("x", "2")]: {} }))).toEqual([]);
});
