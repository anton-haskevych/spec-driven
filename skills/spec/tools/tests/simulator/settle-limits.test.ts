import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";

// A settle whose Git is slow or hangs. The clock moves with each question, and nothing really waits.

const READ = 30_000, MINUTE = 60_000, FIVE_MINUTES = 5 * MINUTE, HOUR = 60 * MINUTE;
const sumOf = (counts: Record<string, number>) => Object.values(counts).reduce((sum, each) => sum + each, 0);

test("a backlog is worked off a minute at a time, one settle after the other. No question comes twice, and nobody hears of it", async () => {
  const wanted = { merged: 6, held: 2, stacked: 2 } as const;
  using at = manyMerges(wanted), calm = manyMerges(wanted);
  at.gitTakes(8_000);
  const ends: string[] = [];
  let asked = 0, landed = 0;
  for (let n = 0; n < 20; n++) {
    const began = at.now() + READ, done = await at.round();
    if (!done) break;
    ends.push(done.said.end);
    asked += sumOf(done.git);
    expect(at.now() - began, "the writes ask nothing").toBeLessThanOrEqual(MINUTE + 3 * 8_000);
    const now = ["merged-1", "merged-2", "merged-3", "merged-4", "merged-5", "merged-6"].filter((spec) => "merges" in (at.otherDocOf(spec, "phases/1") as object)).length;
    if (done.said.end === "time was up") {
      expect([...at.releases().values()].map(({ reason }) => reason).filter((reason) => reason !== "awaiting manual release" && reason !== "")).toEqual([]);
      expect(at.judged()).toEqual([expect.objectContaining({ unanswerable: null, stuck: null, failure: null })]);
    }
    expect(now).toBeGreaterThanOrEqual(landed);
    landed = now;
    expect(at.hears()).toEqual([]);
  }
  expect(ends.filter((end) => end === "time was up").length).toBeGreaterThan(2);
  expect(landed).toBe(6);
  await at.untilStill();
  const first = await calm.settle();
  await calm.untilStill();
  expect(at.board()).toEqual(calm.board());
  // The look whether the clone is whole comes once more with each start.
  expect(asked).toBeLessThanOrEqual(sumOf(first.git) + 3 * ends.length);
});

test("three specs whose Git hangs hold up nobody behind them, and are tried less and less until they answer", async () => {
  using at = manyMerges({ beside: 3, merged: 1 });
  const hanging = ["beside-1", "beside-2", "beside-3"];
  at.gitTakes(10, "beside");
  expect((await at.round())!.said).toMatchObject({ end: "failed", again: 0 });
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("merges");
  const next = (await at.round())!;
  expect([...next.said.withheld!].sort()).toEqual(hanging);
  expect(at.docOf("merged", "phases/1")).toHaveProperty("merges");
  expect(at.hears(), "one bad moment").toEqual([]);

  const tries: number[] = [];
  const began = at.now();
  while (at.now() - began < 4 * HOUR) {
    const done = await at.round();
    if (done?.said.stuck?.size) tries.push(at.now());
  }
  const pauses = tries.slice(1).map((time, n) => time - tries[n]!).filter((pause) => pause > 2 * MINUTE);
  expect(pauses.at(0)).toBeLessThan(15 * MINUTE);
  expect(pauses.at(-1)).toBeGreaterThan(50 * MINUTE);
  expect(pauses.at(-1)).toBeLessThan(HOUR + 2 * MINUTE);
  at.gitTakes(10);
  await at.untilDue(2 * HOUR);
  await at.untilStill();
  expect(at.judged()).toEqual([expect.objectContaining({ stuck: null, failure: null })]);
});

test("a spec that is stuck is told once when its second try fails too, with a time that is still ahead", async () => {
  using at = manyMerges({ beside: 1, merged: 1 });
  at.gitTakes(10, "beside");
  await at.round();
  expect(at.docOf("merged", "phases/1"), "only that spec stops").toHaveProperty("merges");
  expect(at.hears()).toEqual([]);
  while (!(await at.round())?.said.stuck?.size);
  const said = at.hears();
  expect(said).toEqual([expect.stringMatching(/^Couldn't check whether beside-1 shipped: Git took too long\. Trying again at \d\d:\d\d\. Nothing for you to do\.$/)]);
  expect(at.hears()).toEqual([]);
  await at.untilDue(HOUR);
  expect(at.hears()).toEqual([]);
  await at.onlyWaits(2 * FIVE_MINUTES);
  expect(at.hears()).toEqual([]);
});

test("when the minute ends with nothing left to ask, no settle follows at once", async () => {
  using at = manyMerges({ beside: 3 });
  at.gitTakes(10, "beside");
  const { said } = (await at.round())!;
  expect(said.stuck?.size).toBe(3);
  expect(said.again).toBeGreaterThanOrEqual(5 * MINUTE);
});
