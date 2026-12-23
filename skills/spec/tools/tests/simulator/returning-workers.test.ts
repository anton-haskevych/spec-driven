import { describe, expect, test } from "bun:test";
import { ALPHA, BETA, story } from "./story";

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
