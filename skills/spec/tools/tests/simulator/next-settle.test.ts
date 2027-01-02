import { expect, test } from "bun:test";
import { manyMerges } from "../many-merges";
import { task } from "../record-factories";

// What starts the next settle, with the real start and the real settle. A round that finds no reason starts none.

const READ = 30_000, FIVE_MINUTES = 5 * 60_000, HOUR = 60 * 60_000, DAY = 24 * HOUR;
const AUTOMATIC = "---\ndocs: main\nboard:\n  record: on\n---\n";

type Board = ReturnType<typeof manyMerges>;
type Doc = Record<string, unknown> & { tasks: unknown[] };
const edits = (at: Board, kind: Parameters<Board["workOf"]>[0], file: string, change: (now: Doc) => object) =>
  at.somebodyWrites([{ kind, file, doc: (now) => change(now as Doc) }]);

test("a board on which nothing stayed open is left alone for a day, also with work that can't be proven or waits for a person", async () => {
  using at = manyMerges({ merged: 1, held: 1, beside: 1, stacked: 1, ahead: 1 });
  await at.untilStill();
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(await at.untilDue(2 * HOUR)).toBeUndefined();
  expect(await at.round(DAY)).toMatchObject({ wrote: false, git: {} });
  expect(await at.round()).toBeUndefined();
});

test("a fetch that fails once costs a merge five minutes", async () => {
  using at = manyMerges({ elsewhere: 1 });
  at.gitFails("fetch");
  await at.round();
  expect(at.docOf("elsewhere", "phases/1")).not.toHaveProperty("merges");
  at.gitFails(undefined);
  expect(await at.untilDue(HOUR)).toBe(FIVE_MINUTES);
  expect(at.docOf("elsewhere", "phases/1")).toHaveProperty("merges");
});

test("a commit that origin doesn't give is looked for each hour, also behind a wait for a person", async () => {
  using at = manyMerges({ missing: 1, held: 1 });
  await at.untilStill();
  at.commitsArrive();
  expect(await at.untilDue(2 * HOUR)).toBe(HOUR - READ);
  expect(at.docOf("missing", "phases/1")).toHaveProperty("merges");
});

test("what a cut clone denies is asked again within the hour", async () => {
  using at = manyMerges({ beside: 1 });
  at.cutsClone(true);
  await at.untilStill();
  at.cutsClone(false);
  at.commitsArrive("beside");
  expect(await at.untilDue(2 * HOUR)).toBe(HOUR - READ);
  expect(at.docOf("beside", "phases/1")).toHaveProperty("merges");
});

test("a release that runs, or about which GitHub says nothing, isn't hidden by one that waits for a person", async () => {
  using at = manyMerges({ held: 1, merged: 1 }, { minutesLater: 120 });
  at.github.release = "pending";
  await at.untilStill();
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("deployed");
  expect(await at.untilDue(HOUR)).toBeLessThanOrEqual(FIVE_MINUTES);
  at.github.isSilent = true;
  expect(await at.untilDue(HOUR)).toBe(FIVE_MINUTES);
  Object.assign(at.github, { isSilent: false, release: "success" });
  expect(await at.untilDue(HOUR)).toBe(FIVE_MINUTES);
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
});

test("a fresh release is looked at with each read, and so are merges that one settle didn't get to", async () => {
  using fresh = manyMerges({ merged: 1 }, { minutesLater: 3 }), many = manyMerges({ held: 12 });
  await fresh.settle();
  expect(await fresh.untilDue(HOUR)).toBe(READ);
  for (let minute = 0; minute < 8; minute++) await fresh.settle();
  expect(fresh.docOf("merged", "phases/1")).toHaveProperty("deployed");
  await many.settle();
  expect(await many.onlyWaits(0), "at once").toMatchObject({ github: { pulls: 4 } });
  expect(await many.untilDue(HOUR)).toBeUndefined();
});

test("a merge without workflow runs is live ten minutes later, without a new read of the PRs", async () => {
  using at = manyMerges({ merged: 1 }, { minutesLater: 3 });
  await at.round();
  for (let age = 3 * 60_000 + 2 * READ; age < 10 * 60_000; age += READ) await at.onlyWaits(READ);
  expect(at.docOf("merged", "phases/1")).not.toHaveProperty("deployed");
  await at.onlyWaits(READ);
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  expect(await at.onlyWaits(HOUR)).toBeUndefined();
});

test("one silent answer of GitHub doesn't make a fresh release an old one", async () => {
  using at = manyMerges({ merged: 1 }, { minutesLater: 3 });
  at.github.isSilent = true;
  await at.round();
  at.github.isSilent = false;
  expect(await at.onlyWaits(READ)).toMatchObject({ github: { pulls: expect.any(Number) } });
});

test("a write that fails doesn't keep a fresh release waiting", async () => {
  using at = manyMerges({ merged: 1, ahead: 1 }, { minutesLater: 3 });
  at.github.release = "pending";
  await at.round();
  at.mainMoves();
  at.boardIsAway(true);
  expect((await at.round())?.said).toMatchObject({ end: "failed" });
  expect(await at.untilDue(HOUR)).toBe(READ);
});

test("a write that is turned down is tried again after a pause", async () => {
  using at = manyMerges({ merged: 1 });
  at.boardIsAway(true);
  expect((await at.round())?.said).toMatchObject({ end: "failed" });
  at.boardIsAway(false);
  expect(await at.untilDue(HOUR)).toBe(FIVE_MINUTES);
  expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
});

test("when releases get a new policy, the one that the next settle doesn't get to comes soon after", async () => {
  using at = manyMerges({ merged: 11 }, { settings: AUTOMATIC });
  at.github.isSilent = true;
  await at.settle();
  // All are known to be released, and none of it reaches the board.
  at.github.isSilent = false;
  at.boardIsAway(true);
  await at.settle(HOUR);
  await at.settle();
  at.boardIsAway(false);
  at.settingsAre("---\ndocs: main\nboard:\n  record: on\ndeploy:\n  paths: [\"infra/**\"]\n---\n");
  await at.round();
  const released = () => Array.from({ length: 11 }, (_, n) => at.otherDocOf(`merged-${n + 1}`, "phases/1") as object).filter((phase) => "deployed" in phase).length;
  expect(released()).toBe(10);
  await at.round();
  expect(released()).toBe(11);
});

// Each on a board where no round has anything to do.
const CAUSES: Record<string, { happens(at: Board): void; before?(at: Board): void; then: [Parameters<Board["docOf"]>, object] }> = {
  "a new waiter": {
    before: (at) => edits(at, "done", "phases/1", ({ merges: _merges, deployed: _deployed, ...phase }) => phase),
    happens: (at) => edits(at, "beside", "phases/1", (phase) => ({ ...phase, tasks: [...phase.tasks, task({ id: "1.2" })], needsMerged: [`${at.workOf("done").spec}#1`] })),
    then: [["done", "phases/1"], { merges: [{ tasks: ["1.1"] }] }],
  },
  "a late tick": {
    happens: (at) => edits(at, "held", "phases/1", (phase) => ({ ...phase, tasks: [...phase.tasks, task({ id: "1.2", done: true, evidence: `${at.workOf("held").head} on origin/feat/${at.workOf("held").spec}` })] })),
    then: [["held", "phases/1"], { merges: [{ tasks: ["1.1"] }, { tasks: ["1.2"] }] }],
  },
  "a merge that an older version recorded without proof": {
    happens: (at) => edits(at, "held", "phases/2", ({ merges: _, ...phase }) => phase),
    then: [["held", "phases/2"], { merges: [{ tasks: ["2.1"] }] }],
  },
  "a claim that ended": {
    before: (at) => at.takes("merged"),
    happens: (at) => at.givesBack("merged"),
    then: [["merged", "phases/1"], { deployed: "2026-12-21" }],
  },
  "a changed policy": {
    happens: (at) => at.settingsAre(AUTOMATIC),
    then: [["held", "phases/1"], { deployed: "2026-12-21" }],
  },
};

test.each(Object.entries(CAUSES))("%s starts a settle, and the board gets what follows", async (_, { before, happens, then: [[kind, file], follows] }) => {
  using at = manyMerges({ merged: 1, held: 1, done: 1, beside: 1 });
  before?.(at);
  await at.untilStill();
  happens(at);
  expect(at.docOf(kind, file)).not.toMatchObject(follows);
  expect(await at.round()).toBeDefined();
  expect(at.docOf(kind, file)).toMatchObject(follows);
  await at.untilStill();
});

test.each([["comes and goes", false], ["stays", true]])("a claim that %s while a settle runs starts one more, and not again and again", async (_, stays) => {
  using at = manyMerges({ merged: 1 });
  at.github.release = "pending";
  await at.settle();
  at.github.release = "success";
  at.github.duringNext = () => at.takes("merged");
  expect((await at.settle(HOUR)).wrote).toBeFalse();
  if (!stays) at.givesBack("merged");
  expect(await at.round()).toBeDefined();
  expect("deployed" in (at.docOf("merged", "phases/1") as object)).toBe(!stays);
  await at.untilStill();
  expect(await at.untilDue(HOUR)).toBeUndefined();
});

test("another version's look at the board counts for its own rules only, and its answers from Git for everybody", async () => {
  using at = manyMerges({ merged: 2, beside: 1, stacked: 1 });
  await at.untilStill();
  const rows = at.becomesAnotherVersion();
  expect(await at.round()).toMatchObject({ wrote: false, git: {} });
  expect(await at.untilDue(HOUR)).toBeUndefined();
  expect(at.judged()).toEqual(expect.arrayContaining(rows));
  expect(at.judged()).toHaveLength(2);
});

test("a settle that dies leaves its answers to the next one", async () => {
  const wanted = { merged: 1, stacked: 1 } as const;
  using calm = manyMerges(wanted);
  const all = (await calm.settle()).git, questions = Object.values(all).reduce((sum, each) => sum + each, 0), asked: number[] = [];
  for (let died = 1; died < questions; died++) {
    using at = manyMerges(wanted);
    await at.diesAt(died);
    asked.push((await at.round())!.git["merge-base"] ?? 0);
    expect(at.docOf("merged", "phases/1")).toHaveProperty("deployed");
  }
  expect(asked).toEqual(asked.toSorted((a, b) => b - a));
  expect([asked[0], asked.at(-1)]).toEqual([all["merge-base"], 0]);
});
