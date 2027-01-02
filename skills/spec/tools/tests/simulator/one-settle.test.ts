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
  expect(quiet.said).toBe("awaiting manual release");
  // The last two find main's documents in the hub.
  expect(quiet.git).toEqual({ "merge-base": all("merge-base"), log: all("log"), diff: all("diff"), "rev-parse": 1, remote: 1 });
  // For unproven work it goes to the board each time, and there each call is a process too, or several.
  expect(quiet.board).toEqual({ fetchTip: 1, blobIdsByPath: 1, readBlob: 1 + 3 * UNPROVEN * many });
});
