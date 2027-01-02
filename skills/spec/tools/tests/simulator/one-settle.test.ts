import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";
import type { Work } from "../merged-work";
import { task } from "../record-factories";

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

// What each spec costs a settle that has nothing to do. What Git said before is kept. What a commit that is missing costs can't become 0, because it may still come.
const EACH: Record<Work, { "merge-base": number; "cat-file"?: number }> = {
  merged: { "merge-base": 0 },
  done: { "merge-base": 0 },
  held: { "merge-base": 0 },
  ahead: { "merge-base": 0 },
  beside: { "merge-base": 0 },
  missing: { "merge-base": 1, "cat-file": 2 },
  stacked: { "merge-base": 0 },
};
const KINDS = Object.keys(EACH) as Work[];

test.each([1, 12])("a settle with nothing to do asks Git only for what is missing, with %i specs of each kind", async (many) => {
  using at = manyMerges(Object.fromEntries(KINDS.map((kind) => [kind, many])));
  const first = await at.settle();
  expect(first.wrote).toBeTrue();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("merges");
  const quiet = await at.untilQuiet();
  expect(at.docOf("merged", "spec")).toMatchObject({ status: "done" });
  const all = (command: "merge-base" | "cat-file") => many * KINDS.reduce((sum, kind) => sum + (EACH[kind][command] ?? 0), 0);
  // It got to the end, and only the held ones wait.
  expect(quiet.said).toEqual({ end: "waits", why: "awaiting manual release", nextRead: false });
  // Main's documents are found in the hub with the last two, and the clone is asked once whether it is whole.
  expect(quiet.git).toEqual({ "merge-base": all("merge-base"), "cat-file": all("cat-file"), "rev-parse": 2, remote: 1 });
  expect(quiet.board, "what can't be proven is no reason to go to the board").toEqual({});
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

const phaseWith = (...more: unknown[]) => (now: unknown) => ({ ...(now as object), tasks: [...(now as { tasks: unknown[] }).tasks, ...more] });

test("a board that moves at each of four tries costs no further Git, and the fifth lands", async () => {
  using at = manyMerges({ merged: 2, done: 1, missing: 1 }), calm = manyMerges({ merged: 2, done: 1, missing: 1 });
  const byThen = at.othersWrite(Array.from({ length: 4 }, (_, n) => [{ kind: "done", file: "phases/1", doc: (now) => ({ ...(now as object), title: `Title ${n}` }) }]));
  const raced = await at.settle();
  expect(byThen.slice(0, 5)).toEqual(Array(5).fill(byThen[0]!));
  expect(raced.git).toEqual((await calm.settle()).git);
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(at.docOf("done", "phases/1")).toHaveProperty("title", "Title 3");
});

test("a task that appears while the merge is written gets no credit and makes its spec unsure, and the next settle credits it", async () => {
  using at = manyMerges({ merged: 1, done: 1 });
  const { head, spec } = at.workOf("merged");
  // The phase stays open, so only the next settle looks at it again.
  const late = [task({ id: "1.2", done: true, evidence: `${head} on origin/feat/${spec}` }), task({ id: "1.3" })];
  at.othersWrite([[{ kind: "merged", file: "phases/1", doc: phaseWith(...late) }]]);
  const first = await at.settle();
  expect(at.docOf("merged", "phases/1")).toMatchObject({ tasks: [{ id: "1.1" }, { id: "1.2" }, { id: "1.3" }], merges: [{ tasks: ["1.1"] }] });
  expect(first.said).toMatchObject({ end: "failed", unsure: { [spec]: expect.any(String) } });
  await at.settle();
  expect(at.docOf("merged", "phases/1")).toMatchObject({ merges: [{ tasks: ["1.1"] }, { tasks: ["1.2"] }] });
});

test("a newer PR waits for the credit of a task that appears while it is written", async () => {
  using at = manyMerges({ held: 1 });
  await at.untilQuiet();
  const { spec } = at.workOf("held"), head = at.opensAnother("held", 99);
  at.othersWrite([[{ kind: "held", file: "phases/1", doc: phaseWith(task({ id: "1.2", done: true, evidence: `${head} on origin/feat/${spec}` }), task({ id: "1.3" })) }]]);
  expect((await at.settle()).said).toMatchObject({ end: "failed", unsure: { [spec]: expect.any(String) } });
  expect(at.docOf("held", "prs/default")).toMatchObject({ number: 1 });
  await at.settle();
  expect(at.docOf("held", "phases/1")).toMatchObject({ merges: [{ tasks: ["1.1"] }, { number: 1, tasks: ["1.2"] }] });
  expect(at.docOf("held", "prs/default")).toMatchObject({ number: 99, state: "open" });
});

test.each([["merge-base", "merged"], ["log", "stacked"], ["diff", "merged"]] as const)("when git %s runs out of time nothing follows from it, and the next settle asks again", async (command, kind) => {
  using at = manyMerges({ merged: 1, stacked: 1, held: 1 });
  at.gitFails(command);
  const { spec } = at.workOf(kind), failed = await at.settle();
  expect(failed.said).toMatchObject({ end: "failed", why: "Git gave no answer", unsure: { [spec]: "Git gave no answer" } });
  expect("deployed" in (at.docOf("merged", "phases/1") as object)).toBe(kind !== "merged");
  at.gitFails(undefined);
  expect((await at.settle()).said).not.toHaveProperty("unsure");
  await at.settle();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(at.docOf("stacked", "phases/1")).not.toHaveProperty("merges");
});

test("a commit that this clone lacks is no failure", async () => {
  using at = manyMerges({ missing: 1 });
  expect((await at.untilQuiet()).said).toEqual({ end: "waits", why: "waiting for a commit that this clone lacks", nextRead: false });
});

test("a spec that the board turns down is named, and the others land", async () => {
  using at = manyMerges({ merged: 2, done: 1 });
  const { spec } = at.workOf("merged");
  at.othersWrite([[{ kind: "merged", file: "spec", doc: (now) => ({ ...(now as object), name: "another" }) }]]);
  expect((await at.settle()).said).toMatchObject({ end: "failed", unsure: { [spec]: `${spec} is not on the board` } });
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("merges");
  expect(at.otherDocOf("merged-2", "phases/1")).toHaveProperty("merges");
});
