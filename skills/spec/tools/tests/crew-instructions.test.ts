import { expect, test } from "bun:test";
import { currentInstructions, instructionChanges, type Instruction, type Reader } from "../crew/rules/instructions";

const said = (id: string, more: Partial<Instruction> = {}): Instruction => ({ id, kind: "instruction", forWorkers: true, words: id, meaning: id, replaces: [], saidIn: ["m"], bySession: "s", madeAt: 1, ...more });
const phase = (spec: string, ...phases: string[]): Reader => ({ spec, phases });

const FORMAT = said("format");
const WEEKLY = said("weekly", { spec: "reports", phase: "3", replaces: ["format"] });
const DAILY = phase("reports", "4"), WEEKLY_WORKER = phase("reports", "3"), GROUP = phase("reports", "3", "4");

// What each reader is held to, with the exceptions it is told about.
const cases: [what: string, rows: Instruction[], reader: Reader, expected: string[]][] = [
  ["a wide one is for everybody", [FORMAT], DAILY, ["format"]],
  ["one about another spec isn't", [said("a", { spec: "billing" })], DAILY, []],
  ["one about another phase isn't", [said("a", { spec: "reports", phase: "3" })], DAILY, []],
  ["a narrower one replaces it in its place", [FORMAT, WEEKLY], WEEKLY_WORKER, ["weekly"]],
  ["and nowhere else", [FORMAT, WEEKLY], DAILY, ["format"]],
  ["the overseer keeps both, and knows where the wide one doesn't count", [FORMAT, WEEKLY], "overseer", ["format except weekly", "weekly"]],
  ["a babysitter with both phases too", [FORMAT, WEEKLY], GROUP, ["format except weekly", "weekly"]],
  ["two narrow ones together replace it for the group", [FORMAT, WEEKLY, said("daily", { spec: "reports", phase: "4", replaces: ["format"] })], GROUP, ["weekly", "daily"]],
  ["a wider one replaces a narrow one", [said("a", { spec: "reports", phase: "3" }), said("b", { spec: "reports", replaces: ["a"] })], WEEKLY_WORKER, ["b"]],
  ["and for the overseer", [said("a", { spec: "reports", phase: "3" }), said("b", { spec: "reports", replaces: ["a"] })], "overseer", ["b"]],
  ["an ended one is over", [said("a", { endedAt: 2 })], "overseer", []],
  ["when the exception ends the wide one counts there again", [FORMAT, { ...WEEKLY, endedAt: 2 }], WEEKLY_WORKER, ["format"]],
  ["what was replaced for good stays so", [FORMAT, said("b", { replaces: ["format"], endedAt: 2 })], DAILY, []],
  ["a corrected exception is still one", [FORMAT, WEEKLY, said("again", { spec: "reports", phase: "3", replaces: ["weekly"] })], WEEKLY_WORKER, ["again"]],
  ["until the correction ends", [FORMAT, WEEKLY, said("again", { spec: "reports", phase: "3", replaces: ["weekly"], endedAt: 2 })], WEEKLY_WORKER, ["format"]],
  ["phase 3 is also 3a", [WEEKLY], phase("reports", "3a"), ["weekly"]],
  ["3a is not 3, 3b or 30", [said("a", { spec: "reports", phase: "3a" })], phase("reports", "3", "3b", "30"), []],
  ["3 is not 30 or 3.1", [WEEKLY], phase("reports", "30", "3.1"), []],
  ["what only the overseer has to do isn't told to workers", [said("a", { forWorkers: undefined })], DAILY, []],
  ["but it still replaces what they were told", [FORMAT, said("b", { replaces: ["format"], forWorkers: undefined })], DAILY, []],
  ["a promise is the overseer's", [said("p", { kind: "promise" })], DAILY, []],
  ["and the overseer reads it", [said("p", { kind: "promise" })], "overseer", ["p"]],
];

test.each(cases)("%s", (_, rows, reader, expected) => {
  expect(currentInstructions(rows, reader).map(({ row, except }) => [row.id, ...except.length ? ["except", ...except.map(({ id }) => id)] : []].join(" "))).toEqual(expected);
});

const ended = (row: Instruction): Instruction => ({ ...row, endedAt: 2 });

// Who knows what, and what each has to be told after the change.
const changes: [what: string, rows: Instruction[], reader: Reader, known: string[] | undefined, expected: string][] = [
  ["a new one", [FORMAT], DAILY, [], "+format"],
  ["nothing, when it knows it", [FORMAT], DAILY, ["format"], ""],
  ["a narrower one, in its place", [FORMAT, WEEKLY], WEEKLY_WORKER, ["format"], "+weekly -format"],
  ["nothing about it anywhere else", [FORMAT, WEEKLY], DAILY, ["format"], ""],
  ["a group keeps the wide one beside it", [FORMAT, WEEKLY], GROUP, ["format"], "+weekly"],
  ["one that ended", [ended(FORMAT)], DAILY, ["format"], "-format"],
  ["the wide one again, when the exception ends", [FORMAT, ended(WEEKLY)], WEEKLY_WORKER, ["weekly"], "+format -weekly"],
  ["nothing about one that came and ended before it heard", [ended(FORMAT)], DAILY, [], ""],
  ["nothing that only the overseer has to do", [said("a", { forWorkers: undefined }), said("p", { kind: "promise" })], DAILY, [], ""],
  ["that the overseer took one over", [FORMAT, said("a", { replaces: ["format"], forWorkers: undefined })], DAILY, ["format"], "-format"],
  ["everything, when an older version started it", [FORMAT, WEEKLY], WEEKLY_WORKER, undefined, "+weekly"],
];

test.each(changes)("a worker is told %s", (_, rows, reader, known, expected) => {
  const { added = [], ended: gone = [] } = instructionChanges(rows, reader, known) ?? {};
  expect([...added.map((id) => `+${id}`), ...gone.map((id) => `-${id}`)].join(" ")).toBe(expected);
});
