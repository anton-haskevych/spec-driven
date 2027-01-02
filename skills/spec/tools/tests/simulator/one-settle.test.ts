import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";

test("a settle proves a merge that GitHub shows, and none whose work wasn't in the PR or isn't on main yet", async () => {
  using at = manyMerges({ merged: 1, ahead: 1, beside: 1, missing: 1, stacked: 1 });
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "open" });
  await at.settle();
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "merged", number: 1 });
  expect(at.docOf("merged", "phases/1")).toMatchObject({ merges: [{ number: 1, tasks: ["1.1"] }] });
  for (const kind of ["ahead", "beside", "missing", "stacked"] as const) expect(at.docOf(kind, "phases/1"), kind).not.toHaveProperty("merges");

  at.mainMoves();
  await at.settle();
  expect(at.docOf("ahead", "phases/1")).toMatchObject({ merges: [{ number: 2, tasks: ["1.1"] }] });
  for (const kind of ["beside", "missing", "stacked"] as const) expect(at.docOf(kind, "phases/1"), kind).not.toHaveProperty("merges");
});
