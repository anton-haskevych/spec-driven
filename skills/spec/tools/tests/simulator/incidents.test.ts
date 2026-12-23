import { describe, expect, test } from "bun:test";
import { pause, handOff, resumeCrew, takeOver } from "../../crew/rules/takeover";
import { wrongNow } from "./checks";
import { computer } from "./computer";
import { apply, type Event } from "./events";
import type { Luck } from "./processes";

// What really went wrong with crews, and what could, played on the same made-up computer as the random orders.

const ALPHA = "crew-alpha", BETA = "crew-beta";

function story() {
  const world = computer();
  const { store, jobs, hosts } = world;
  const happens = async (...events: Event[]) => {
    for (const event of events) await apply(world, event);
    expect(wrongNow(world)).toEqual([]);
  };
  return {
    ...world, happens,
    tick: (crew: typeof ALPHA | typeof BETA) => happens({ what: "whole tick", crew }),
    wait: (seconds: number) => happens({ what: "wait", seconds }),
    // Lets the only waiting process go on until it is about to make this call.
    async until(call: RegExp) {
      const job = jobs.waiting().at(-1)!;
      while (job.state === "waiting" && !call.test(job.call)) await jobs.advance(job.id);
      return { goesOn: (luck: Luck) => jobs.advance(job.id, luck), finish: () => jobs.finish(job.id), dies: () => jobs.kill(job.id) };
    },
    rows: (target: string, spec = "alpha") => store.read().workers.filter((worker) => worker.spec === spec && worker.target === target).map(({ state }) => state),
    running: (spec = "alpha") => hosts.sessions.filter((each) => hosts.alive(each) && each.title.startsWith(spec)).map(({ title }) => title).sort(),
    run: (id = ALPHA) => store.read().runs.find((each) => each.id === id)!,
  };
}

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

  test("the reply to a start got lost: the worker is found and never started twice", async () => {
    const { happens, until, tick, wait, rows, running } = story();
    await happens({ what: "tick", crew: ALPHA });
    const launching = await until(/^answer to start alpha execute 1/);
    await launching.goesOn("answer lost");
    launching.dies();
    expect(rows("1")).toEqual(["uncertain"]);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["uncertain"]);
    await wait(130);
    await tick(ALPHA);
    expect(rows("1")).toEqual(["started"]);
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

describe("a worker that left and runs again", () => {
  async function afterItsEnd(does: "dies" | "leaves edits" = "dies") {
    const it = story();
    await it.tick(ALPHA);
    if (does === "leaves edits") await it.tick(BETA);
    await it.happens({ what: "session", which: 0, does: "claims" }, { what: "session", which: 0, does }, { what: "wait", seconds: 130 });
    return it;
  }

  test("a second process looks while it wakes: nobody gives its slot away", async () => {
    const it = await afterItsEnd();
    await it.happens({ what: "pause", crew: ALPHA });
    await it.tick(ALPHA);
    await it.happens({ what: "resume", crew: ALPHA }, { what: "wake", crew: ALPHA });
    const waking = await it.until(/^answer to wake/);
    await it.tick(BETA);
    expect(it.rows("1")).toEqual(["uncertain"]);
    await waking.finish();
    expect(it.rows("1")).toEqual(["started"]);
  });

  test("somebody resumes it while its phase is starting anew: nothing new starts in its folder, and it gets its place back", async () => {
    const it = await afterItsEnd();
    await it.happens({ what: "pause", crew: BETA });
    await it.tick(BETA);
    await it.happens({ what: "tick", crew: ALPHA });
    const launching = await it.until(/^place alpha execute 1/);
    await it.happens({ what: "by hand", which: 0 });
    await it.tick(BETA);
    expect(it.store.read().workers.find(({ session }) => session === "c1")).toMatchObject({ state: "ended", astray: true });
    await launching.finish();
    expect(it.rows("1")).toEqual(["ended", "withdrawn"]);
    // Nobody has its place any more, so it gets that back.
    await it.tick(ALPHA);
    expect(it.rows("1")).toEqual(["started", "withdrawn"]);
  });

  test("it is written to right before its claim goes back: it keeps the claim", async () => {
    const it = story();
    await it.tick(ALPHA);
    await it.happens({ what: "session", which: 0, does: "claims" }, { what: "session", which: 0, does: "dies" }, { what: "wait", seconds: 130 }, { what: "tick", crew: BETA });
    const closing = await it.until(/^release alpha execute 1/);
    await it.happens({ what: "wake", crew: ALPHA });
    const waking = await it.until(/^answer to wake/);
    await closing.finish();
    expect(it.store.read().claims).toHaveLength(1);
    await waking.finish();
    expect(it.rows("1")).toEqual(["started"]);
  });

  test("the last free slot is promised to another crew: it is not woken", async () => {
    const it = await afterItsEnd("leaves edits");
    expect(it.running("beta")).toHaveLength(2);
    await it.tick(ALPHA);
    await it.happens({ what: "wake", crew: ALPHA });
    await it.jobs.finish(it.jobs.waiting().at(-1)!.id);
    expect(it.rows("1")).toEqual(["ended"]);
    await it.tick(BETA);
    expect(it.running("beta")).toHaveLength(3);
  });

  test("its claim is being released: it is not woken until that is done", async () => {
    const it = await afterItsEnd();
    await it.happens({ what: "pause", crew: ALPHA }, { what: "origin goes" });
    await it.tick(ALPHA);
    await it.happens({ what: "resume", crew: ALPHA }, { what: "wake", crew: ALPHA });
    await it.jobs.finish(it.jobs.waiting().at(-1)!.id);
    expect(it.rows("1")).toEqual(["ended"]);
    expect(it.running()).not.toContain("alpha execute 1");
  });

  test("a start that arrives when nobody expects it any more: it is noticed, and nothing starts in its folder", async () => {
    const it = story();
    it.hosts.arriveAfter(1_000_000);
    await it.happens({ what: "tick", crew: ALPHA });
    const launching = await it.until(/^answer to start alpha execute 1/);
    launching.dies();
    await it.happens({ what: "pause", crew: ALPHA }, { what: "wait", seconds: 130 });
    await it.tick(ALPHA);
    expect(it.rows("1")).toEqual(["withdrawn"]);
    for (const late of it.hosts.onItsWay()) it.hosts.arrive(late).byHand = true;
    await it.tick(ALPHA);
    expect(it.rows("1")).toEqual(["started"]);
  });
});
