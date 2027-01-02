import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";
import type { Work } from "../merged-work";

test("a settle proves a merge that GitHub shows, and none whose work wasn't in the PR or isn't on main yet", async () => {
  using at = manyMerges({ merged: 1, ahead: 1, beside: 1, missing: 1, stacked: 1 });
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "open" });
  await at.settle();
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "merged", number: 1 });
  // Nobody has to wait for the next settle: what this one proved it also releases.
  expect(at.docOf("merged", "phases/1")).toMatchObject({ merges: [{ number: 1, tasks: ["1.1"] }], deployed: "2026-12-21" });
  for (const kind of ["ahead", "beside", "missing", "stacked"] as const) expect(at.docOf(kind, "phases/1"), kind).not.toHaveProperty("merges");

  at.mainMoves();
  await at.settle();
  expect(at.docOf("ahead", "phases/1")).toMatchObject({ merges: [{ number: 2, tasks: ["1.1"] }] });
  for (const kind of ["beside", "missing", "stacked"] as const) expect(at.docOf(kind, "phases/1"), kind).not.toHaveProperty("merges");
});

// What each spec costs a settle that has nothing to do. Everything about unproven work is asked by both halves. Later phases
// only lower these numbers. What a commit that is missing costs can't become 0, because it may still come.
const EACH: Record<Work, { "merge-base": number; log?: number; diff?: number }> = {
  merged: { "merge-base": 0 },
  done: { "merge-base": 0 },
  // For all three of its phases together.
  held: { "merge-base": 1, diff: 1 },
  ahead: { "merge-base": 4 },
  beside: { "merge-base": 4 },
  missing: { "merge-base": 6 },
  stacked: { "merge-base": 4, log: 2 },
};
const KINDS = Object.keys(EACH) as Work[], UNPROVEN = 4;

test.each([1, 12])("a settle with nothing to do asks Git as much as it does today, with %i specs of each kind", async (many) => {
  using at = manyMerges(Object.fromEntries(KINDS.map((kind) => [kind, many])));
  const first = await at.settle();
  expect(first.wrote).toBeTrue();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("merges");
  const quiet = await at.untilQuiet();
  expect(at.docOf("merged", "spec")).toMatchObject({ status: "done" });
  const all = (command: "merge-base" | "log" | "diff") => many * KINDS.reduce((sum, kind) => sum + (EACH[kind][command] ?? 0), 0);
  // It got to the end, and only the held ones wait.
  expect(quiet.said).toEqual({ end: "waits", why: "awaiting manual release", nextRead: false });
  // The last two find main's documents in the hub.
  expect(quiet.git).toEqual({ "merge-base": all("merge-base"), log: all("log"), diff: all("diff"), "rev-parse": 1, remote: 1 });
  // For unproven work it goes to the board each time, and there each call is a process too, or several.
  expect(quiet.board).toEqual({ fetchTip: 1, blobIdsByPath: 1, readBlob: 1 + 3 * UNPROVEN * many });
});

test("a fresh release asks for the next read of the PRs, and one that waits for a person doesn't", async () => {
  using at = manyMerges({ held: 1, merged: 1 }, { minutesLater: 3 });
  expect(await at.settle()).toMatchObject({ said: { end: "waits", nextRead: true } });
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("deployed");
  for (let minute = 0; minute < 8; minute++) await at.settle();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect((await at.settle()).said).toEqual({ end: "waits", why: "awaiting manual release", nextRead: false });
});

test("merges that one settle didn't get to ask for the next read", async () => {
  using at = manyMerges({ held: 12 });
  expect((await at.settle()).said.nextRead).toBeTrue();
  expect((await at.settle()).said.nextRead).toBeFalse();
});

test("a settle says that the board took nothing, and the next one brings it there", async () => {
  using at = manyMerges({ merged: 1 });
  at.boardIsAway(true);
  expect((await at.settle()).said).toMatchObject({ end: "failed", why: "origin unreachable" });
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "open" });
  at.boardIsAway(false);
  expect((await at.settle()).said).toEqual({ end: "finished", nextRead: false });
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
});

test("a project with default settings has nothing to release", async () => {
  using at = manyMerges({ done: 1 }, { settings: "" });
  expect((await at.settle()).said).toEqual({ end: "not here", why: "published board settings unavailable" });
});

test("a commit that arrives late proves its merge, though the hub knows nothing new", async () => {
  using at = manyMerges({ missing: 1 });
  await at.untilQuiet();
  expect(at.docOf("missing", "phases/1")).not.toHaveProperty("merges");
  at.commitsArrive();
  await at.settle();
  expect(at.docOf("missing", "phases/1")).toMatchObject({ merges: [{ number: 1, tasks: ["1.1"] }] });
});
