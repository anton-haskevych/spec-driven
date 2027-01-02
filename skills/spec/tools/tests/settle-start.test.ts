import { expect, test } from "bun:test";
import { upkeepOn } from "../sync/keep-current";
import { DAILY } from "../sync/stuck-specs-rules";
import { failed, type SettleEnding } from "../sync/settle-ending";
import { fakeOrigin, originPorts, pullReading } from "./fake-origin";
import { hubFolder } from "./hub-fixture";

const READ_MS = 30_000, FIVE_MINUTES = 5 * 60_000;
const FINISHED: SettleEnding = { end: "finished", again: DAILY };

// Sessions of one computer on one clock, with a settle that ends as the test says. A test plays the process that a round
// starts with `runs`, so it decides whether that one ever comes up.
function computer() {
  const folder = hubFolder(), origin = fakeOrigin();
  const at = { now: 1_800_000_000_000, started: 0, main: "a".repeat(40), gitDown: false, start: () => {}, ends: async (): Promise<SettleEnding> => FINISHED };
  const session = () => {
    const ports = originPorts(origin, () => at.now);
    return upkeepOn(folder.open(), "p", {
      ...ports,
      pause: () => Bun.sleep(0),
      async remote(known) {
        const state = await ports.remote(known);
        if (at.gitDown) return { ok: false, reason: "offline" };
        return state.ok ? { ok: true, value: { ...state.value, main: { name: "main", tip: at.main, person: "someone", subject: "work" } } } : state;
      },
      settleSoon() { at.started++; at.start(); },
      settle: () => at.ends(),
    });
  };
  const one = session();
  return Object.assign(at, {
    origin, session, runs: () => one.settle(), problem: () => one.hub.db.query<{ failure: string | null }, []>("SELECT failure FROM judged_projects").get()?.failure ?? undefined,
    // One more read of everything, and how many processes it started.
    async round(after = READ_MS) {
      const before = at.started;
      at.now += after;
      await one.refresh({ every: 0, pulls: 0 });
      return at.started - before;
    },
    [Symbol.dispose]: () => folder[Symbol.dispose](),
  });
}

async function quiet() {
  const mac = computer();
  mac.origin.pulls.set(1, pullReading(1));
  mac.origin.write("someone", "new board", { "specs/x/spec.json": "{}" });
  expect(await mac.round()).toBe(1);
  await mac.runs();
  return mac;
}

test("eight sessions that wait for one read start one settle", async () => {
  using mac = computer();
  await Promise.all(Array.from({ length: 8 }, () => mac.session().refresh({ every: READ_MS, patience: 10_000 })));
  expect(mac.started).toBe(1);
});

test.each([["a process that never comes up or dies", false], ["a start that fails", true]])("%s blocks nobody, and the next read starts one again", async (_, fails) => {
  using mac = await quiet();
  if (fails) mac.start = () => { throw Error("no more processes"); };
  mac.origin.pulls.set(1, pullReading(1, { state: "MERGED" }));
  expect(await mac.round()).toBe(1);
  const before = mac.started;
  for (const other of [mac.session(), mac.session()]) await other.refresh({ every: READ_MS });
  expect(mac.started).toBe(before);
  expect(await mac.round()).toBe(1);
  await mac.runs();
  expect(await mac.round()).toBe(0);
});

test("only what a settle judges by starts the next one", async () => {
  using mac = await quiet();
  const { origin } = mac;
  expect(await mac.round(), "nothing").toBe(0);
  origin.ci.set(1, "FAILURE");
  expect(await mac.round(), "CI").toBe(0);
  const changes: Record<string, () => void> = {
    "a PR": () => void origin.pulls.set(1, pullReading(1, { draft: true })),
    "a board document": () => void origin.write("someone", "card", { "cards/c1.json": "{}" }),
    main: () => { mac.main = "b".repeat(40); },
    "a claim": () => void origin.take("taras", "x", "1"),
    "a claim that is given back": () => void origin.free("x", "1"),
  };
  for (const [what, happens] of Object.entries(changes)) {
    happens();
    expect(await mac.round(), what).toBe(1);
    await mac.runs();
    expect(await mac.round(), `after ${what}`).toBe(0);
  }
});

test("what changes while a settle runs starts one more, and not beside it", async () => {
  using mac = await quiet();
  const running = Promise.withResolvers<SettleEnding>();
  mac.ends = () => running.promise;
  mac.main = "b".repeat(40);
  await mac.round();
  const settling = mac.runs();
  mac.origin.write("someone", "card", { "cards/c1.json": "{}" });
  expect(await mac.round(), "one at a time").toBe(0);
  running.resolve(FINISHED);
  await settling;
  expect(await mac.round()).toBe(1);
});

test("a settle is repeated when it asked for that, and after a failure within five minutes", async () => {
  using mac = await quiet();
  let moves = 0;
  const startsAfter = async (ending: SettleEnding) => {
    mac.ends = async () => ending;
    mac.main = String(++moves).padStart(40, "c");
    await mac.round();
    await mac.runs();
    for (let waited = READ_MS; waited <= 3 * FIVE_MINUTES; waited += READ_MS) if (await mac.round()) return waited;
    return undefined;
  };
  expect(await startsAfter(failed("origin unreachable"))).toBe(FIVE_MINUTES);
  expect(await startsAfter(failed("origin unreachable", READ_MS))).toBe(READ_MS);
  expect(await startsAfter({ end: "waits", why: "release pending", again: READ_MS })).toBe(READ_MS);
  expect(await startsAfter({ end: "waits", why: "release pending", again: 2 * FIVE_MINUTES })).toBe(2 * FIVE_MINUTES);
  expect(await startsAfter(FINISHED)).toBeUndefined();
});

test("when a time comes, eight sessions start one settle without a new read, and the next read replaces one that dies", async () => {
  using mac = await quiet();
  mac.main = "b".repeat(40);
  await mac.round();
  mac.ends = async () => failed("origin unreachable");
  await mac.runs();
  // A read that changes nothing, newer than the last start.
  expect(await mac.round()).toBe(0);
  const before = mac.started;
  const looks = () => Promise.all(Array.from({ length: 8 }, () => mac.session().refresh({ every: Infinity, pulls: Infinity })));
  mac.now += FIVE_MINUTES - READ_MS - 1;
  await looks();
  expect(mac.started, "not yet").toBe(before);
  mac.now += 1;
  await looks();
  await looks();
  expect(mac.started).toBe(before + 1);
  expect(await mac.round()).toBe(1);
});

test("a clock that is set back doesn't put off the next settle until it catches up", async () => {
  using mac = await quiet();
  mac.now -= 2 * DAILY;
  await mac.session().refresh({ every: Infinity, pulls: Infinity });
  expect(mac.started).toBe(2);
});

test("a read that began before a settle and was stored after it still starts one", async () => {
  using mac = await quiet();
  mac.main = "b".repeat(40);
  await mac.round();
  mac.origin.pulls.set(1, pullReading(1, { state: "MERGED" }));
  const reading = mac.round();
  mac.now += 10_000;
  mac.ends = async () => { await reading; return FINISHED; };
  await mac.runs();
  const before = mac.started;
  await mac.session().refresh({ every: Infinity, pulls: Infinity });
  expect(mac.started).toBe(before + 1);
});

test("a problem is gone once a settle ends well, also when the PRs were read again meanwhile", async () => {
  using mac = await quiet();
  mac.main = "b".repeat(40);
  await mac.round();
  mac.ends = async () => failed("origin unreachable");
  await mac.runs();
  expect(mac.problem()).toBe("origin unreachable");
  mac.ends = async () => { await mac.round(); return FINISHED; };
  await mac.runs();
  expect(mac.problem()).toBeUndefined();
});

test("nobody starts a settle while GitHub or Git gives no answer", async () => {
  using mac = await quiet();
  mac.main = "b".repeat(40);
  mac.origin.githubDown = true;
  expect(await mac.round()).toBe(0);
  mac.origin.githubDown = false;
  mac.gitDown = true;
  expect(await mac.round(4 * READ_MS)).toBe(0);
  mac.gitDown = false;
  expect(await mac.round(4 * READ_MS)).toBe(1);
});
