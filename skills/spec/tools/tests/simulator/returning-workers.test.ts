import { describe, expect, test } from "bun:test";
import type { Worker } from "../../crew/rules/crews";
import { fateOfMessage } from "../../crew/rules/worker-life";
import { computer } from "./computer";
import { apply, type Event } from "./events";
import { play } from "./play";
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

  // SIM_SEED 660661 of 2.142.2, without the steps that change nothing.
  test("a person resumes it while its message is on its way, and it ends before that arrives: its phase isn't started again beside it", async () => {
    const it = story();
    await it.tick(ALPHA);
    await it.happens({ what: "session", which: 1, does: "dies" }, { what: "pause", crew: BETA });
    await it.tick(BETA);
    await it.happens({ what: "wake", crew: ALPHA });
    const waking = await it.until(/^answer to wake alpha execute 2/);
    await it.happens({ what: "by hand", which: 0 });
    await it.tick(ALPHA);
    await it.happens({ what: "session", which: 1, does: "dies" });
    await it.tick(ALPHA);
    expect(it.rows("2")).toEqual(["uncertain"]);
    await waking.finish();
    expect(it.rows("2")).toEqual(["started"]);
    expect(it.running().filter((title) => title === "alpha execute 2")).toHaveLength(1);
  });

  test("somebody resumes it while its phase is starting anew: nothing new starts in its folder, and it gets its place back", async () => {
    const it = await afterItsEnd();
    await it.happens({ what: "pause", crew: BETA });
    await it.tick(BETA);
    await it.happens({ what: "tick", crew: ALPHA });
    const launching = await it.until(/^place alpha execute 1/);
    await it.happens({ what: "by hand", which: 0 });
    await it.tick(BETA);
    expect(it.store.read().workers.find(({ session }) => session?.startsWith("c0000001"))).toMatchObject({ state: "ended", astray: true });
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

  // CI seed 994470080 of 2.106.0, without the steps that change nothing. `play` finds out when its claim goes to the crew.
  test("a person resumes it in a tab of their own and leaves edits there: the phase waits for them, and nothing is stuck", async () => {
    const person: Event[] = [{ what: "by hand", which: 0 }, { what: "open tab", crew: ALPHA }, { what: "session", which: 0, does: "leaves edits" }];
    await play(computer(), [{ what: "whole tick", crew: ALPHA }, { what: "session", which: 0, does: "dies" }, { what: "pause", crew: ALPHA }, { what: "pause", crew: BETA }, { what: "wait", seconds: 130 }, { what: "whole tick", crew: BETA },
      ...person, { what: "resume", crew: ALPHA }, { what: "wait", seconds: 130 }, { what: "whole tick", crew: ALPHA }], { apply });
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

  test("a start was refused, and the next try is listed before its row knows it: it is not taken for the first one", async () => {
    const it = story();
    await it.happens({ what: "tick", crew: ALPHA });
    const refused = await it.until(/^answer to start alpha execute 1/);
    await refused.goesOn("refused");
    refused.dies();
    await it.happens({ what: "tick", crew: ALPHA });
    const again = await it.until(/^answer to start alpha execute 1/);
    await it.wait(110);
    await it.tick(BETA);
    await again.finish();
    expect(it.rows("1")).toEqual(["withdrawn", "started"]);
    expect(it.store.read().workers.filter(({ astray }) => astray)).toEqual([]);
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

test.each([
  ["a worker runs and its host named the turn", "uncertain", "unknown", "running", 1, "arrived", "turn"],
  ["it runs, and a person may have woken it", "uncertain", "unknown", "running", 1, undefined, undefined],
  ["it runs, and nothing can come any more", "uncertain", "unknown", "running", 200, "arrived", undefined],
  ["the worker ran already, so that it runs says nothing", "started", "unknown", "running", 200, undefined, undefined],
  ["its host is sure that it isn't there", "started", "absent", "running", 200, "never arrived", undefined],
  ["it isn't there yet and may still come", "started", "absent", "running", 1, undefined, undefined],
  ["the worker ended, and nobody can say", "started", "unknown", "ended", 200, "ended without it", undefined],
] as const)("a message: %s", (_, state, lookup, kind, seconds, fate, accepted) => {
  const worker: Worker = { id: "w", project: "crm", host: "codex", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 0, state, sentAt: 0,
    message: { resume: state === "uncertain", turns: "", boundary: "", input: "", ...(accepted && { accepted }) } };
  const liveness = kind === "ended" ? { kind, proof: "process-gone" } as const : { kind };
  expect(fateOfMessage(worker, { lookup, liveness }, seconds * 1000)).toBe(fate);
});
