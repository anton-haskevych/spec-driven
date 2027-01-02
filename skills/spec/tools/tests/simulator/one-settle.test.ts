import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";
import { task } from "../record-factories";

const FIVE_MINUTES = 5 * 60_000;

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

const sumOf = (counts: Record<string, number>) => Object.values(counts).reduce((sum, each) => sum + each, 0);

test("a settle with nothing new asks nobody anything, and one new merge costs what it costs alone", async () => {
  using at = manyMerges({ merged: 2, done: 4, held: 3, beside: 2, stacked: 2, ahead: 1 }), alone = manyMerges({ ahead: 1 });
  expect((await at.settle()).wrote).toBeTrue();
  await at.untilQuiet();
  await alone.untilQuiet();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(await at.settle()).toMatchObject({ said: { end: "waits", why: "awaiting manual release" }, wrote: false, git: {}, board: {}, github: {} });

  for (const board of [at, alone]) board.mainMoves();
  const among = await at.settle(), only = await alone.settle();
  expect(at.docOf("ahead", "phases/1")).toHaveProperty("deployed");
  expect(only.git["merge-base"]).toBeGreaterThan(0);
  // Whether main still has what it had, once for all. And the code that two others add, because main could have that by now.
  expect(among.git).toEqual({ ...only.git, "merge-base": only.git["merge-base"]! + 1, log: 2, "rev-parse": expect.any(Number) });
  expect(among.git).toHaveProperty("diff", 1);
  await at.settle();
  expect((await at.settle()).git).toEqual({});
});

test("a commit that is missing costs the same whatever else is on the board", async () => {
  using at = manyMerges({ missing: 2, merged: 3, held: 2, beside: 2, stacked: 2, done: 3 }), alone = manyMerges({ missing: 2 });
  const quiet = await at.untilQuiet();
  expect(sumOf(quiet.git)).toBeGreaterThan(0);
  expect(quiet.git).toEqual((await alone.untilQuiet()).git);
  expect(quiet.board, "what can't be proven is no reason to go to the board").toEqual({});
});

test("one changed spec costs the same on a board of 10 specs and of 1,000", async () => {
  using small = manyMerges({ merged: 1, done: 9 }), large = manyMerges({ merged: 1, done: 999 });
  const few = await small.settle(), many = await large.settle();
  expect(large.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(sumOf(few.git)).toBeGreaterThan(0);
  expect([many.git, many.board, many.github]).toEqual([few.git, few.board, few.github]);
});

test("a merge that GitHub's lists no longer have is proven and released", async () => {
  using at = manyMerges({ ahead: 1 }, { isListed: false });
  await at.untilQuiet();
  at.mainMoves();
  await at.settle();
  expect(at.docOf("ahead", "phases/1")).toHaveProperty("deployed");
});

test("a settle says that the board took nothing, and the next one brings it there", async () => {
  using at = manyMerges({ merged: 1 });
  at.boardIsAway(true);
  expect((await at.settle()).said).toMatchObject({ end: "failed", why: "origin unreachable" });
  expect(at.docOf("merged", "prs/default")).toMatchObject({ state: "open" });
  at.boardIsAway(false);
  expect((await at.settle()).said).toMatchObject({ end: "finished" });
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
});

test("a project with default settings has nothing to release", async () => {
  using at = manyMerges({ done: 1 }, { settings: "" });
  expect((await at.settle()).said).toMatchObject({ end: "not here", why: "published board settings unavailable" });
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
  expect(first.said).toMatchObject({ end: "failed", stuck: new Map() });
  await at.settle();
  expect(at.docOf("merged", "phases/1")).toMatchObject({ merges: [{ tasks: ["1.1"] }, { tasks: ["1.2"] }] });
});

test("a newer PR waits for the credit of a task that appears while it is written", async () => {
  using at = manyMerges({ held: 1 });
  await at.untilQuiet();
  const { spec } = at.workOf("held"), head = at.opensAnother("held", 99);
  at.othersWrite([[{ kind: "held", file: "phases/1", doc: phaseWith(task({ id: "1.2", done: true, evidence: `${head} on origin/feat/${spec}` }), task({ id: "1.3" })) }]]);
  expect((await at.settle()).said).toMatchObject({ end: "failed", stuck: new Map() });
  expect(at.docOf("held", "prs/default")).toMatchObject({ number: 1 });
  await at.settle();
  expect(at.docOf("held", "phases/1")).toMatchObject({ merges: [{ tasks: ["1.1"] }, { number: 1, tasks: ["1.2"] }] });
  expect(at.docOf("held", "prs/default")).toMatchObject({ number: 99, state: "open" });
});

test.each([["merge-base", "merged"], ["log", "stacked"], ["diff", "merged"]] as const)("when git %s runs out of time nothing follows from it, and it is asked again when its time comes", async (command, kind) => {
  using at = manyMerges({ merged: 1, stacked: 1, held: 1 });
  at.gitFails(command);
  const { spec } = at.workOf(kind), failed = await at.settle();
  expect(failed.said.end).toBe("failed");
  expect(failed.said.stuck?.get(spec)).toEqual({ why: "too slow", raw: expect.stringContaining("timed out after") });
  expect("deployed" in (at.docOf("merged", "phases/1") as object)).toBe(kind !== "merged");
  at.gitFails(undefined);
  expect((await at.settle()).said.withheld, "too early").toContain(spec);
  expect((await at.settle(FIVE_MINUTES)).said.stuck).toEqual(new Map());
  await at.settle();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(at.docOf("stacked", "phases/1")).not.toHaveProperty("merges");
});

test("a commit that this clone lacks is no failure", async () => {
  using at = manyMerges({ missing: 1 });
  expect((await at.untilQuiet()).said).toMatchObject({ end: "waits", why: "waiting for a commit that this clone lacks" });
});

test("a spec that the board turns down is named, and the others land", async () => {
  using at = manyMerges({ merged: 2, done: 1 });
  const { spec } = at.workOf("merged");
  at.othersWrite([[{ kind: "merged", file: "spec", doc: (now) => ({ ...(now as object), name: "another" }) }]]);
  expect((await at.settle()).said).toMatchObject({ end: "failed", stuck: new Map([[spec, { why: "refused", raw: `${spec} is not on the board` }]]) });
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("merges");
  expect(at.otherDocOf("merged-2", "phases/1")).toHaveProperty("merges");
});
