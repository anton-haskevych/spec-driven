import { expect, test } from "bun:test";
import { workerInTheCloud } from "./cloud";
import { tasksOf } from "./cloud-world";
import { ALPHA, BETA, story } from "./story";

// The crew and a cloud worker talk, and a person stops one, brings its phase back or moves one there.

const MINUTE = 60;

function withWorker(target = "1") {
  const it = story(), worker = workerInTheCloud(it, ALPHA, target);
  const answer = () => { for (const question of it.cloud.questions.open()) it.cloud.questions.answer(question); };
  // A look at origin, and then the tick that goes by it.
  const look = async () => { await it.tick(BETA); await it.tick(ALPHA); };
  return { ...it, worker, answer, look, told: () => worker.itself.told.map((text) => text.split("\n")[0]) };
}

test("from the start to the delivery: launched, asked, answered, done, and its phase is free again", async () => {
  const it = story(), job = await it.launchInCloud(ALPHA, 0);
  await it.jobs.finish(job.id);
  const row = () => it.store.read().workers.find(({ cloud }) => cloud)!, itself = it.hosts.sessions.find(({ host }) => host === "claude-cloud")!;
  it.cloud.act(itself, "one task");
  it.cloud.act(itself, "asks");
  await it.tick(ALPHA);
  expect(it.cloud.questions.all()).toMatchObject([{ phase: "1", by: row().session, text: expect.stringMatching(/^Which one/) }]);
  await it.wait(9 * 60 * MINUTE);
  await it.tick(ALPHA);
  it.cloud.questions.answer(it.cloud.questions.open()[0]!);
  await it.tick(ALPHA);
  expect(itself.told).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*anton: "yes to Which one/)]);
  it.cloud.act(itself, "finishes");
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect(row()).toMatchObject({ state: "ended", leftWhy: "finished its phase" });
  expect(tasksOf(it.plan[0]!).every((task) => it.cloud.ticks().some((tick) => tick.task === task && tick.at === "origin"))).toBeTrue();
  expect(it.store.read().claims.some(({ session }) => session === row().session)).toBeFalse();
  expect([itself.told.length, it.rows("1")]).toEqual([1, ["ended"]]);
});

test("an answer that no commit confirms goes out once more under its number, and after that its launch is closed", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "asks");
  await it.look();
  it.answer();
  await it.tick(ALPHA);
  await it.wait(44 * MINUTE);
  await it.look();
  expect(it.told()).toEqual(["Message 1"]);
  await it.wait(2 * MINUTE);
  await it.look();
  expect(it.told()).toEqual(["Message 1", "Message 1"]);
  await it.wait(29 * MINUTE);
  await it.look();
  expect(it.rows("1")).toEqual(["started"]);
  await it.wait(2 * MINUTE);
  await it.look();
  expect([it.told().length, it.worker.row()?.leftWhy, it.worker.isClaimed()]).toEqual([2, "went quiet in the cloud", false]);
});

test("a second question while the first is open takes its place, and one after an answer waits until that arrived", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "asks");
  await it.look();
  it.answer();
  await it.tick(ALPHA);
  it.cloud.act(it.worker.itself, "asks");
  await it.look();
  // The round that saw the confirmation came after the first of these ticks.
  await it.look();
  const [first, second, ...others] = it.cloud.questions.all();
  expect([first?.answer, second?.text === first?.text, second?.answer, others]).toEqual([expect.any(String), false, undefined, []]);
  expect(it.worker.row()?.cloud?.question?.answerNumber).toBeUndefined();
  // Asked again before anybody answered: it is one question all the same.
  it.worker.itself.told.push("Message 2\n\ngo on");
  it.cloud.act(it.worker.itself, "asks");
  await it.look();
  expect([it.cloud.questions.all().length, it.cloud.questions.open().length]).toEqual([2, 1]);
});

test.each([["done too early", undefined], ["finishes", "conflict"], ["finishes", "key"]] as const)("a question that was answered is not asked again after a person is asked about its work (%s, %s)", async (does, wrong) => {
  const it = withWorker(), { itself, row } = it.worker;
  it.cloud.act(itself, "asks");
  await it.look();
  it.answer();
  await it.look();
  for (const _ of ["the worker hears it", "a person hears it"]) {
    it.cloud.act(itself, does);
    if (wrong) it.cloud.goesWrong(row()!, wrong);
    await it.look();
    await it.look();
  }
  it.answer();
  await it.look();
  it.cloud.act(itself, "claims");
  await it.look();
  await it.look();
  expect(it.cloud.questions.all().map(({ by }) => by)).toEqual([it.worker.session, "crew"]);
  expect(itself.told.map((text) => /came back, at|The answer to your question "(?:Which one|The cloud worker)/.exec(text)?.[0])).toEqual([
    'The answer to your question "Which one', "came back, at", 'The answer to your question "The cloud worker']);
  expect([...it.cloud.lineOf(row()!).mind.answers.values()]).toEqual([1, 1]);
});

test("45 quiet minutes give one nudge, 30 more close the launch, and the phase goes on here", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "one task");
  await it.look();
  await it.wait(46 * MINUTE);
  await it.look();
  expect(it.told()).toEqual(["Message 1"]);
  // It answers, so its silence begins again.
  it.cloud.act(it.worker.itself, "claims");
  await it.look();
  await it.wait(40 * MINUTE);
  await it.look();
  expect(it.told()).toHaveLength(1);
  await it.wait(6 * MINUTE);
  await it.look();
  await it.wait(31 * MINUTE);
  await it.look();
  expect([it.told().length, it.worker.row()?.leftWhy]).toEqual([2, "went quiet in the cloud"]);
  await it.happens({ what: "session", which: it.hosts.sessions.filter(it.hosts.alive).findIndex(({ title }) => title === "alpha execute 2"), does: "finishes" });
  await it.tick(ALPHA);
  expect(it.rows("1")).toEqual(["ended", "started"]);
});

test("a night asleep is no silence, and neither is a week whose limit is used up", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "one task");
  await it.look();
  await it.wait(9 * 60 * MINUTE);
  it.cloud.act(it.worker.itself, "claims");
  await it.tick(ALPHA);
  expect(it.told()).toEqual([]);
  // This time nothing came. Only a look at origin can say so.
  await it.wait(9 * 60 * MINUTE);
  await it.tick(ALPHA);
  expect(it.told()).toEqual([]);
  it.cloud.limitIsUsedUp = true;
  await it.wait(24 * 60 * MINUTE);
  await it.look();
  await it.wait(24 * 60 * MINUTE);
  await it.look();
  expect([it.told(), it.rows("1")]).toEqual([[], ["started"]]);
  it.cloud.limitIsUsedUp = false;
  await it.look();
  expect([it.told(), it.rows("1")]).toEqual([["Message 1"], ["started"]]);
});

test("one that died with a question and a branch that moved: it is told twice, its answer still goes out, and it is closed", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "one task");
  it.cloud.laneMoves(it.worker.row()!);
  it.cloud.act(it.worker.itself, "asks");
  it.worker.itself.life = "died";
  for (let looks = 0; looks < 12 && it.worker.row()?.state === "started"; looks++) { await it.look(); it.answer(); await it.wait(31 * MINUTE); }
  expect([it.worker.row()?.leftWhy, it.worker.itself.told.filter((text) => text.includes("Merge") || text.includes("moved")).length, it.worker.itself.told.some((text) => text.includes("anton:"))]).toEqual(["went quiet in the cloud", 2, true]);
});

test("two launches of one phase left commits that did not fit: the note names both branches", async () => {
  const it = withWorker(), leaves = async (id: string) => {
    it.cloud.laneMoves(it.store.read().workers.find((row) => row.id === id)!);
    const session = it.hosts.sessions.findLast(({ host }) => host === "claude-cloud")!;
    it.cloud.act(session, "claims");
    it.cloud.laneMoves(it.store.read().workers.find((row) => row.id === id)!);
    await it.jobs.finish((await it.leaveCloud(id, "stopped")).id);
    await it.wait(6 * MINUTE);
    await it.tick(ALPHA);
  };
  await leaves(it.worker.id);
  await it.jobs.finish((await it.launchNamed(ALPHA, "1", true)).id);
  await leaves(it.store.read().workers.findLast(({ cloud }) => cloud)!.id);
  expect(it.cloud.notes.get("alpha 1")?.match(/origin\/cloud\/alpha-1-\w+/g)).toHaveLength(2);
});

test("a stop: its last push within five minutes counts, later ones don't, and only a person starts the phase again", async () => {
  const it = withWorker();
  await it.jobs.finish((await it.leaveCloud(it.worker.id, "stopped")).id);
  expect(it.worker.itself.told).toEqual([expect.stringContaining("Stop now.")]);
  it.cloud.act(it.worker.itself, "one task");
  await it.wait(4 * MINUTE);
  await it.look();
  expect(it.rows("1")).toEqual(["started"]);
  await it.wait(2 * MINUTE);
  await it.tick(ALPHA);
  expect(it.worker.row()).toMatchObject({ state: "ended", closing: { stoodDown: true } });
  it.cloud.act(it.worker.itself, "finishes");
  await it.happens({ what: "session", which: it.hosts.sessions.filter(it.hosts.alive).findIndex(({ title }) => title === "alpha execute 2"), does: "finishes" });
  for (let ticks = 0; ticks < 3; ticks++) { await it.wait(60 * MINUTE); await it.look(); }
  expect([it.rows("1"), it.cloud.ticks().map(({ task }) => task)]).toEqual([["ended"], ["1.1"]]);
  await it.jobs.finish((await it.launchNamed(ALPHA, "1", false)).id);
  expect(it.rows("1")).toEqual(["ended", "started"]);
});

test("a stop while the phase's branch takes no commits: it ends all the same, and the note says where its last push is", async () => {
  const it = withWorker();
  it.cloud.act(it.worker.itself, "one task");
  it.cloud.isInReview = true;
  await it.look();
  await it.jobs.finish((await it.leaveCloud(it.worker.id, "stopped")).id);
  await it.wait(6 * MINUTE);
  await it.look();
  expect(it.rows("1")).toEqual(["started"]);
  await it.wait(5 * MINUTE);
  await it.look();
  expect([it.rows("1"), it.worker.row()?.closing?.stoodDown, it.cloud.ticks()]).toEqual([["ended"], true, []]);
  expect(it.cloud.notes.get("alpha 1")).toContain("They are on origin/cloud/alpha-1-1a2b3c4d");
});

test("a person was asked about it, and it is brought back before they answer: the phase doesn't wait for that question", async () => {
  const it = withWorker(), wrong = () => { it.cloud.act(it.worker.itself, "finishes"); it.cloud.goesWrong(it.worker.row()!, "conflict"); };
  wrong();
  await it.look();
  wrong();
  await it.look();
  await it.look();
  expect(it.cloud.questions.open()).toMatchObject([{ by: "crew" }]);
  await it.jobs.finish((await it.leaveCloud(it.worker.id, "back")).id);
  await it.wait(6 * MINUTE);
  await it.look();
  expect([it.rows("1")[0], it.cloud.questions.open()]).toEqual(["ended", []]);
});

test("a stop while nobody knows whether it started holds as well, and a crew without an overseer closes it at once", async () => {
  const it = story(), job = await it.launchInCloud(ALPHA, 0);
  await (await it.until(/^start .* in the cloud$/)).goesOn("answer lost");
  await it.jobs.finish(job.id);
  const row = it.store.read().workers.find(({ cloud }) => cloud)!;
  await it.jobs.finish((await it.leaveCloud(row.id, "stopped")).id);
  await it.wait(20 * MINUTE);
  // The other crew looks twice first: nothing came within 15 minutes, and that is not why it ends.
  for (const crew of [BETA, BETA, ALPHA, ALPHA] as const) await it.tick(crew);
  expect(it.rows("1")).toEqual(["ended"]);

  const other = withWorker();
  await other.happens({ what: "hand off", crew: ALPHA });
  await other.jobs.finish((await other.leaveCloud(other.worker.id, "stopped")).id);
  expect(other.worker.row()).toMatchObject({ state: "ended", closing: { stoodDown: true } });
});

test("a phase moves: its worker here leaves first, then it starts in the cloud without a slot, and never here", async () => {
  const it = story();
  await it.tick(ALPHA);
  const here = it.store.read().workers.find(({ target }) => target === "1")!;
  it.store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((each) => each.id === here.id ? { ...each, moveToCloud: { notes: [] } } : each) } }));
  await it.tick(ALPHA);
  expect(it.rows("1")).toEqual(["started"]);
  await it.happens({ what: "session", which: it.hosts.sessions.findIndex(({ title }) => title === "alpha execute 1"), does: "gives back" });
  await it.wait(3 * MINUTE);
  await it.tick(ALPHA);
  expect(it.store.read().workers.filter(({ target, spec }) => target === "1" && spec === "alpha")).toMatchObject([{ state: "ended" }, { state: "started", cloud: { base: "c0ffee" } }]);
});

test("after a move, a cloud start that never came holds the phase until a person decides", async () => {
  const it = story();
  await it.tick(ALPHA);
  const here = it.store.read().workers.find(({ target }) => target === "1")!;
  it.store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((each) => each.id === here.id ? { ...each, moveToCloud: { notes: [] } } : each) } }));
  await it.happens({ what: "session", which: it.hosts.sessions.findIndex(({ title }) => title === "alpha execute 1"), does: "gives back" });
  await it.wait(3 * MINUTE);
  it.cloud.losesStarts = true;
  await it.happens({ what: "tick", crew: ALPHA });
  const start = await it.until(/^start .* in the cloud$/);
  await start.goesOn("answer lost");
  await start.finish();
  for (let ticks = 0; ticks < 4; ticks++) { await it.wait(20 * MINUTE); await it.tick(BETA); await it.tick(ALPHA); }
  expect(it.rows("1")).toEqual(["ended", "withdrawn"]);
  await it.happens({ what: "session", which: it.hosts.sessions.filter(it.hosts.alive).findIndex(({ title }) => title === "alpha execute 2"), does: "finishes" }, { what: "tick", crew: BETA });
  await (await it.until(/^place|^read the board/)).dies();
  await it.wait(3 * MINUTE);
  await it.jobs.finish((await it.launchNamed(ALPHA, "1", false)).id);
  expect(it.rows("1")).toEqual(["ended", "withdrawn", "started"]);
});
