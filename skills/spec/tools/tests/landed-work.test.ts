import { expect, test } from "bun:test";
import { parseLaunchTitle } from "../launch/title";
import { launches, OLD_THREAD, RESERVED_RUNNING, RESERVED_UNFINISHED, ROW_ONLY_RUNNING } from "./crew-orphan-rows";
import { hasLanded, offerAgain, unlandedPhases, type PhaseCommits, type ReachedCommits } from "../crew/landed-work";

const phase = (facts: Partial<PhaseCommits> = {}): PhaseCommits =>
  ({ spec: "alpha", phase: "1", done: true, unpushed: false, shipped: false, recorded: ["on"], ...facts });
const offline = { unread: "origin is unreachable" };
const answer = (sha: string) => sha === "on" ? true : sha === "off" ? false : offline;
const reached: ReachedCommits = { commit: answer, launch: answer };

const mergeBack = { kind: "unfinished", missing: "merge-back" };
const openTasks = { kind: "unfinished", missing: "tasks" };
const landed = { kind: "landed" };

test.each<[string, Partial<PhaseCommits>, object]>([
  ["every commit and the last launch are there", { recorded: ["on", "on"], closed: { endHead: "on" } }, landed],
  ["an earlier task commit is missing, though the last one is there", { recorded: ["off", "on"] }, mergeBack],
  ["a fix after the last tick is missing", { closed: { endHead: "off" } }, mergeBack],
  ["a missing commit wins over an unread one", { recorded: ["?", "off"] }, mergeBack],
  ["origin cannot be read", { recorded: ["?"] }, { kind: "unknown", reason: offline.unread }],
  ["origin cannot be read for the last launch", { closed: { endHead: "?" } }, { kind: "unknown", reason: offline.unread }],
  ["no recorded commit, so its last launch decides", { recorded: [], closed: { endHead: "off" } }, mergeBack],
  ["an old plan with neither commits nor a closed launch", { recorded: [] }, landed],
  ["nothing recorded and a launch nobody can account for", { recorded: [], closed: {} }, { kind: "unknown" }],
  ["the commits decide when the last folder is gone", { closed: {} }, landed],
  ["its PR is merged, whatever the commits say", { recorded: ["off"], shipped: true }, landed],
  ["open tasks", { done: false }, openTasks],
  ["a tick that was not pushed", { unpushed: true }, openTasks],
])("%s", (_, facts, expected) => {
  expect(hasLanded(phase(facts), reached)).toMatchObject(expected);
});

test("dependents wait for done phases that have not landed, and an open phase is not one of them", () => {
  const phases = [phase(), phase({ phase: "2", recorded: ["off"] }), phase({ phase: "3", recorded: ["?"] }), phase({ phase: "4", done: false })];
  expect(unlandedPhases(phases, reached).map(entry => entry.phase)).toEqual(["2", "3"]);
});

// On December 21 two of the 36 rows with nobody behind them belonged to phases that were still open on the board.
test("of the 36 old rows nobody works on, 34 landed without any handoff line and 2 are offered again", () => {
  const open = new Set(["old-3 execute 4", "old-7 execute 3"]);
  const held = [RESERVED_RUNNING, RESERVED_UNFINISHED, OLD_THREAD, ROW_ONLY_RUNNING];
  const answers = launches.filter(row => !held.some(id => row.id.endsWith(id))).map(({ title }) => {
    const { spec, phase: id = "" } = parseLaunchTitle(title)!;
    return hasLanded(phase({ spec, phase: id, done: !open.has(title), closed: {} }), reached).kind;
  });
  expect(answers.filter(kind => kind === "landed")).toHaveLength(34);
  expect(answers.filter(kind => kind === "unfinished")).toHaveLength(2);
});

test("only unfinished work is started again, and not after somebody told its worker to stop", () => {
  const unfinished = { kind: "unfinished", missing: "tasks" } as const;
  expect([{ kind: "landed" } as const, unfinished, { kind: "unknown", reason: "origin" } as const].map((landed) => offerAgain(landed))).toEqual([false, true, false]);
  expect(offerAgain(unfinished, true)).toBe(false);
});
