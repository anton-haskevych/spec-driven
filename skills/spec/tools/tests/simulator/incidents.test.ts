import { describe, expect, test } from "bun:test";
import { handOff, pause, resumeCrew, takeOver } from "../../crew/rules/takeover";
import { ALPHA, BETA, story } from "./story";

// What really went wrong with crews, and what could, played on the same made-up computer as the random orders.

describe("a crew that got stuck", () => {
  test("a finished worker nobody noticed: the next tick of any crew frees its slot and starts what waited for it", async () => {
    const { tick, running, happens, rows } = story();
    await tick(ALPHA);
    await happens({ what: "session", which: 0, does: "finishes" }, { what: "pause", crew: BETA }, { what: "wait", seconds: 130 });
    await tick(BETA);
    expect(rows("1")).toEqual(["ended"]);
    await tick(ALPHA);
    expect(running()).toContain("alpha execute 5");
  });

  test("another spec saves while a launch is under way: the launch goes on", async () => {
    const { happens, until, tick, rows } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^start alpha execute 1/);
    await tick(BETA);
    await launching.finish();
    expect(rows("1")).toEqual(["started"]);
  });

  test("somebody finishes a phase while a tick still reads the board: it isn't started again", async () => {
    const { happens, until, tick, wait, rows } = story();
    await happens({ what: "tick", crew: ALPHA });
    const reading = await until(/^look at the folders/);
    await happens({ what: "own session", crew: ALPHA }, { what: "session", which: 0, does: "finishes" });
    await wait(130);
    await tick(BETA);
    expect(rows("1")).toEqual(["ended"]);
    await reading.finish();
    expect(rows("1")).toEqual(["ended"]);
  });

  test("a worker hands off half way and its session stays open: its place is free, and the next one goes on", async () => {
    const { happens, tick, wait, rows, store } = story();
    await tick(ALPHA);
    await happens({ what: "session", which: 0, does: "gives back" });
    expect(rows("1")).toEqual(["started"]);
    await wait(130);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["ended", "started"]);
    // What it made counts, or a phase that never moves would be tried for ever.
    expect(store.read().workers[0]?.closing).toBeDefined();
  });

  test("the reply to a start got lost: the worker is found and never started twice", async () => {
    const { happens, until, tick, wait, rows, running, hosts } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^answer to start alpha execute 1/);
    await launching.goesOn("answer lost");
    launching.dies();
    expect(rows("1")).toEqual(["uncertain"]);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["uncertain"]);
    await wait(130);
    await happens({ what: "take over", crew: ALPHA }, { what: "tick", crew: ALPHA });
    const lookup = await until(/^find alpha execute 1/);
    await lookup.goesOn("answer lost");
    await lookup.finish();
    expect(rows("1")).toEqual(["uncertain"]);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["started"]);
    expect(hosts.sessions.filter(s => s.title === "alpha execute 1")).toHaveLength(1);
    expect(running().filter((title) => title === "alpha execute 1")).toHaveLength(1);
  });

  test("a start that never happened: its slot is free after two minutes, not for good", async () => {
    const { happens, until, tick, wait, rows } = story();
    await happens({ what: "tick", crew: ALPHA });
    await (await until(/^start alpha execute 1/)).goesOn("dies");
    await tick(ALPHA);
    expect(rows("1")).toEqual(["uncertain"]);
    await wait(130);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["withdrawn", "started"]);
  });

  test("a question stops its own phase and what needs it. Everything else goes on", async () => {
    const { tick, happens, wait, running, plan } = story();
    await tick(ALPHA);
    await happens({ what: "session", which: 0, does: "asks" });
    await wait(130);
    await tick(ALPHA);
    expect(plan.filter(({ asked }) => asked).map(({ id }) => id)).toEqual(["1"]);
    expect(running()).toEqual(["alpha execute 2", "alpha execute 3", "alpha execute 4"]);
    await happens({ what: "answer", crew: ALPHA });
    await tick(ALPHA);
    expect(running()).toContain("alpha execute 1");
  });

  test("origin doesn't answer while a worker is closed: its slot is free, and its claim goes back later", async () => {
    const { tick, happens, wait, rows, store, origin } = story();
    await tick(ALPHA);
    await happens({ what: "session", which: 0, does: "claims" }, { what: "session", which: 0, does: "dies" }, { what: "origin goes" }, { what: "pause", crew: BETA });
    await wait(130);
    await tick(BETA);
    expect(rows("1")).toEqual(["ended"]);
    expect(store.read().claims).toMatchObject([{ phase: "1", releasing: true }]);
    await happens({ what: "origin is back" });
    await tick(ALPHA);
    expect(origin.refs.size).toBe(0);
    expect(rows("1")).toEqual(["ended", "started"]);
  });
});

describe("a phase that a person took over", () => {
  // CI seed 616752778 of 2.103.0, without the steps that change nothing.
  test("the person's command died before the rows changed: the old worker is not woken beside them", async () => {
    const { tick, happens, until, rows, running, hosts, takeClaim } = story();
    await tick(BETA);
    await happens({ what: "take away", crew: BETA });
    const taking = await until(/^change the rows/);
    taking.dies();
    const original = hosts.sessions[0]!, person = hosts.sessions.find(session => session.id.startsWith("own"))!;
    await happens({ what: "session", which: 0, does: "dies" }, { what: "pause", crew: ALPHA }, { what: "wait", seconds: 130 });
    // The other crew only looks, so its place is still free.
    await tick(ALPHA);
    expect(rows("1", "beta")).toEqual(["ended"]);
    await happens({ what: "wake", crew: BETA });
    const waking = await until(/^answer to wake/);
    await waking.finish();
    expect(rows("1", "beta")).toEqual(["ended"]);
    expect(hosts.alive(original)).toBeFalse();
    expect(takeClaim(person)).toBeTrue();
    expect(running("beta").filter((title) => title === "beta execute 1")).toHaveLength(1);
  });

  test("nobody can read their session while the rows don't know it yet: it keeps the claim", async () => {
    const { tick, happens, until, store } = story();
    await tick(BETA);
    await happens({ what: "take away", crew: BETA });
    (await until(/^change the rows/)).dies();
    await happens({ what: "tick", crew: ALPHA });
    const looking = await until(/^list own/);
    await looking.goesOn("refused");
    await looking.finish();
    expect(store.read().claims).toMatchObject([{ phase: "1", session: expect.stringContaining("own") }]);
  });

  // The same seed, once the order above was right.
  test("the person is done with it: the worker that lost it has no way back", async () => {
    const { tick, happens, rows, hosts, jobs, store, message } = story();
    await tick(BETA);
    await happens({ what: "take away", crew: BETA });
    await jobs.finish(jobs.waiting()[0]!.id);
    const [lost] = store.read().workers;
    expect(lost?.closing).toEqual({ takenOver: true });
    const person = hosts.sessions.filter(hosts.alive).findIndex(({ id }) => id.startsWith("own"));
    await happens({ what: "session", which: person, does: "asks" }, { what: "session", which: 0, does: "dies" }, { what: "pause", crew: ALPHA }, { what: "wait", seconds: 130 });
    await tick(ALPHA);
    expect(rows("1", "beta")).toEqual(["ended", "ended"]);
    const waking = await message(BETA, lost!.id, true);
    await jobs.finish(waking.id);
    expect(rows("1", "beta")).toEqual(["ended", "ended"]);
  });
});

describe("two ticks at once", () => {
  test("one chose a phase, and the other started and finished it meanwhile: it is not started again", async () => {
    const { happens, until, tick, rows } = story();
    await happens({ what: "pause", crew: BETA }, { what: "tick", crew: ALPHA });
    const slow = await until(/^take a slot for alpha execute 1/);
    await tick(ALPHA);
    await happens({ what: "session", which: 0, does: "finishes" }, { what: "wait", seconds: 130 });
    await tick(BETA);
    expect(rows("1")).toEqual(["ended"]);
    await slow.finish();
    expect(rows("1")).toEqual(["ended"]);
  });

  test("one looks while the other is still making the folder: it leaves that launch alone", async () => {
    const { happens, until, tick, rows } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^place alpha execute 1/);
    await tick(BETA);
    expect(rows("1")).toEqual(["starting"]);
    launching.dies();
    await tick(BETA);
    expect(rows("1")).toEqual(["withdrawn"]);
  });
});

describe("two overseers", () => {
  test("a pause that meets a takeover stays, and the new overseer can pause and hand off", async () => {
    const { editRun, run, tick, running } = story();
    // The user says "pause" to the old one while the new one takes over.
    editRun(ALPHA, (it) => takeOver(it, { by: "new", asked: true, overseer: { kind: "running" } }));
    editRun(ALPHA, pause);
    expect(run()).toMatchObject({ state: "paused", overseer: "new" });
    await tick(ALPHA);
    expect(running()).toEqual([]);
    expect(editRun(ALPHA, (it) => resumeCrew(it, "o1")).ok).toBeFalse();
    expect(editRun(ALPHA, (it) => resumeCrew(it, "new")).ok).toBeTrue();
    editRun(ALPHA, pause);
    // The other order.
    editRun(ALPHA, (it) => takeOver(it, { by: "newer", asked: true, overseer: { kind: "running" } }));
    expect(run()).toMatchObject({ state: "paused", overseer: "newer" });
    expect(editRun(ALPHA, (it) => handOff(it, "newer")).ok).toBeTrue();
    expect(run()).toMatchObject({ state: "paused" });
    expect(run().overseer).toBeUndefined();
  });

  test("a takeover between the choice and the send: the old overseer sends nothing", async () => {
    const { happens, until, running, rows } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^start alpha execute 1/);
    await happens({ what: "take over", crew: ALPHA });
    await launching.finish();
    expect(running()).toEqual([]);
    expect(rows("1")).toEqual(["withdrawn"]);
  });

  test("a takeover between the send and the reply: the worker keeps its place, and its id is saved", async () => {
    const { happens, until, rows, running, tick } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^answer to start alpha execute 1/);
    await happens({ what: "take over", crew: ALPHA });
    await launching.finish();
    expect(rows("1")).toEqual(["started"]);
    expect(running()).toEqual(["alpha execute 1"]);
    await tick(ALPHA);
    expect(running()).toHaveLength(4);
  });

  test("without the user's word nobody takes a crew from an overseer that may still run", () => {
    const { run } = story();
    const take = (overseer: Parameters<typeof takeOver>[1]["overseer"], asked = false) => takeOver(run(), { by: "new", asked, overseer }).ok;
    expect([take({ kind: "running" }), take({ kind: "unknown", reason: "no list" }), take({ kind: "ended", proof: "process-gone" }), take({ kind: "running" }, true)]).toEqual([false, false, true, true]);
  });
});
