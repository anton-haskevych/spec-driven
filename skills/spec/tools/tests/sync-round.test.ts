import { expect, test } from "bun:test";
import { claimsOf, storeReleased, storeTaken } from "../claims/claim-store";
import { bookkeeping } from "../hub/change";
import { eventsAfter, newestEvent } from "../hub/events";
import type { Hub } from "../hub/open";
import { confirmedRecord, storedTip } from "../record/confirmed";
import { storeWrite } from "../record/confirm-write";
import { pushedBranch } from "../sync/cloud-tips";
import { beginRound, storeRound } from "../sync/round";
import { upkeepOn } from "../sync/keep-current";
import { fakeOrigin, originPorts, pullReading } from "./fake-origin";
import { hubFolder, valueOf } from "./hub-fixture";

const PROJECT = "p";
const LEASE = 45_000;
const row = { project: PROJECT, spec: "tags", phase: "4", session: "", person: "", machine: "", cwd: "", takenAt: "" };

const eventsOf = (hub: Hub, seq = 0) => valueOf(eventsAfter(hub, { hub: hub.id, seq })).events.map(({ seq: _seq, at: _at, project: _project, ...event }) => event);
const holders = (hub: Hub) => valueOf(claimsOf(hub, PROJECT)).map(({ spec, phase, person }) => `${spec} ${phase} ${person}`);
const readAt = (hub: Hub, part: "record" | "claims") =>
  hub.db.query<{ at: number }, []>(`SELECT ${part}_at AS at FROM synced`).get()?.at;

// A round in two halves, so that something can happen between reading the remote and storing it.
function rounds(origin: ReturnType<typeof fakeOrigin>, hub: Hub, clone = origin.clone()) {
  let holder = 0;
  const begin = (at: number) => {
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", `holder-${++holder}`, at, LEASE))!;
    const begun = valueOf(beginRound(hub, PROJECT, lease, at));
    const state = valueOf(clone.state(begun.known));
    return { store: () => storeRound(hub, begun, state, clone.history), end: () => valueOf(bookkeeping.giveBackLease(hub, lease)) };
  };
  return { clone, begin, whole(at: number) {
    const round = begin(at);
    const problem = round.store();
    round.end();
    return problem;
  } };
}

function board() {
  const home = hubFolder();
  const hub = home.open();
  const origin = fakeOrigin();
  origin.write("taras", "join tags", { "meta.json": "{}", "specs/tags/spec.json": "1", "specs/tags/phases/4.json": "0 of 8" });
  const { whole, begin, clone } = rounds(origin, hub);
  expect(whole(1)).toBeUndefined();
  return { home, hub, origin, whole, begin, clone, since: valueOf(newestEvent(hub)) };
}

test("each change on the board becomes one event with its author, and the hub holds the newest documents", () => {
  const { home, hub, origin, whole, since } = board();
  using _ = home;
  expect(eventsOf(hub).map(({ kind }) => kind)).toEqual(["board-loaded"]);
  origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  origin.write("anton", "set tags (plan v2)", { "specs/tags/spec.json": "2", "specs/people/spec.json": "1" });
  const tip = origin.write("taras", "session ended", { "sessions/abc.json": undefined });
  expect(whole(2)).toBeUndefined();

  expect(eventsOf(hub, since)).toEqual([
    { kind: "board-changed", spec: "tags", phase: "4", person: "taras", text: "tick tags 4.1" },
    { kind: "board-changed", spec: "tags", person: "anton", text: "set tags (plan v2)" },
    { kind: "board-changed", spec: "people", person: "anton", text: "set tags (plan v2)" },
    { kind: "session-seen", person: "taras", text: "session ended" },
  ]);
  const view = valueOf(confirmedRecord(hub, PROJECT));
  expect(view.tip).toEqual({ kind: "at", sha: tip });
  expect(view.doc("specs/tags/phases/4.json")).toBeUndefined();
  expect(hub.db.query("SELECT path, body FROM documents ORDER BY path").all()).toEqual([
    { path: "meta.json", body: "{}" }, { path: "specs/people/spec.json", body: "1" },
    { path: "specs/tags/phases/4.json", body: "1 of 8" }, { path: "specs/tags/spec.json", body: "2" },
  ]);
  expect(whole(3)).toBeUndefined();
  expect(eventsOf(hub, since)).toHaveLength(4);
});

test("a round that slept until somebody else took over stores nothing", () => {
  const { home, hub, origin, begin, whole } = board();
  using _ = home;
  origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  origin.take("taras", "tags", "4");
  const slept = begin(10);
  origin.free("tags", "4");
  expect(whole(10 + LEASE)).toBeUndefined();
  const [events, claims, at] = [eventsOf(hub), holders(hub), readAt(hub, "claims")];
  expect(slept.store()).toContain("Another session");
  expect([eventsOf(hub), holders(hub), readAt(hub, "claims")]).toEqual([events, claims, at]);
});

test("a round whose lease ran out still counts when nobody took it", () => {
  const { home, hub, origin, begin } = board();
  using _ = home;
  const tip = origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  expect(begin(10).store()).toBeUndefined();
  expect(valueOf(storedTip(hub, PROJECT))).toBe(tip);
});

test("a command that stores its own change in the middle of a round leaves no event twice and none out", () => {
  const { home, hub, origin, begin, whole, clone, since } = board();
  using _ = home;
  const own = origin.write("anton", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  origin.write("taras", "tick tags 4.2", { "specs/tags/phases/4.json": "2 of 8" });
  const round = begin(10);
  storeWrite(hub, PROJECT, clone.history, own, 11);
  expect(round.store()).toBeUndefined();
  round.end();
  // Taras's change isn't in the hub yet, so the board doesn't count as read at 10.
  expect(valueOf(storedTip(hub, PROJECT))).toBe(own);
  expect(readAt(hub, "record")).toBe(11);
  whole(20);
  expect(eventsOf(hub, since).map(({ text }) => text)).toEqual(["tick tags 4.1", "tick tags 4.2"]);
});

test("a command that slept after its push doesn't take the board back", () => {
  const { home, hub, origin, whole, clone, since } = board();
  using _ = home;
  const own = origin.write("anton", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  const newer = origin.write("taras", "tick tags 4.2", { "specs/tags/phases/4.json": "2 of 8" });
  whole(10);
  storeWrite(hub, PROJECT, clone.history, own, 5);
  expect(valueOf(storedTip(hub, PROJECT))).toBe(newer);
  expect(eventsOf(hub, since)).toHaveLength(2);
});

test("a second clone goes on from what the first one stored, and a replaced board is read again", () => {
  const { home, hub, origin } = board();
  using _ = home;
  const second = rounds(origin, hub);
  origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  second.whole(10);
  expect(eventsOf(hub).at(-1)?.text).toBe("tick tags 4.1");
  const third = rounds(origin, hub);
  origin.replaceRecord({ "specs/new/spec.json": "1" });
  third.whole(20);
  expect(eventsOf(hub).at(-1)?.kind).toBe("board-loaded");
  expect(hub.db.query("SELECT path FROM documents").all()).toEqual([{ path: "specs/new/spec.json" }]);
});

test("what happened to a claim here after the remote was read wins over what was read", () => {
  const { home, hub, origin, begin, whole } = board();
  using _ = home;
  origin.take("taras", "tags", "4");
  origin.take("taras", "tags", "5");
  const round = begin(10);
  const seq = valueOf(newestEvent(hub));
  // Phase 4 is given back, although the hub never had it. Phase 6 is taken.
  storeReleased(hub, { ...row, sha: origin.free("tags", "4")! }, seq);
  storeTaken(hub, PROJECT, origin.take("anton", "tags", "6")!, seq, true);
  round.store();
  round.end();
  expect(holders(hub)).toEqual(["tags 5 taras", "tags 6 anton"]);
  whole(20);
  expect(holders(hub)).toEqual(["tags 5 taras", "tags 6 anton"]);
});

test("a command that slept after giving a claim back doesn't free the next holder's", () => {
  const { home, hub, origin, whole } = board();
  using _ = home;
  origin.take("anton", "tags", "4");
  whole(10);
  const seq = valueOf(newestEvent(hub));
  const sha = origin.free("tags", "4")!;
  origin.take("taras", "tags", "4");
  whole(20);
  storeReleased(hub, { ...row, sha: sha }, seq);
  expect(holders(hub)).toEqual(["tags 4 taras"]);
  expect(eventsOf(hub).at(-1)?.kind).toBe("claim-taken");
});

test("a command that slept after taking a phase doesn't take it from the next holder", () => {
  const { home, hub, origin, whole } = board();
  using _ = home;
  const seq = valueOf(newestEvent(hub));
  const slept = origin.take("anton", "tags", "4")!;
  origin.free("tags", "4");
  origin.take("taras", "tags", "4");
  whole(20);
  storeTaken(hub, PROJECT, slept, seq, true);
  expect(holders(hub)).toEqual(["tags 4 taras"]);
});

test("a change of a phase and a claim on it arrive in the same round", () => {
  const { home, hub, origin, whole } = board();
  using _ = home;
  origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  origin.take("taras", "tags", "4");
  whole(10);
  expect(holders(hub)).toEqual(["tags 4 taras"]);
});

// A session that keeps the project current, on a clock that moves by hand.
function keeper(hub: Hub, origin = fakeOrigin()) {
  const clock = { now: 1_000_000 };
  const ports = originPorts(origin, () => clock.now);
  const upkeep = upkeepOn(hub, PROJECT, ports);
  return { clock, origin, ports, upkeep, async later(change: Parameters<typeof pullReading>[1]) {
    origin.pulls.set(7, pullReading(7, change));
    clock.now += 61_000;
    await upkeep.current({ every: 0 });
  } };
}
const pullEvents = (hub: Hub) => eventsOf(hub).filter(({ kind }) => kind === "pr-changed").map(({ text }) => text);
const pullRow = (hub: Hub, number = 7) => hub.db.query<{ at: number; answer: string }, [number]>("SELECT seen_at AS at, answer FROM pulls WHERE number = ?").get(number);

test("a decision about an open PR on github.com is news once, and an unanswered question changes nothing", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { origin, later, clock, upkeep } = keeper(hub);
  origin.pulls.set(6, pullReading(6, { state: "MERGED" }));
  await later({ labels: ["hold-for-review"] });
  await later({ labels: ["hold-for-review"], review: "approved", reviewIds: ["r1:APPROVED"] });
  await later({ review: "approved", reviewIds: ["r1:APPROVED"] });
  origin.githubDown = true;
  const answered = clock.now;
  origin.write("taras", "tick tags 4.1", { "specs/tags/phases/4.json": "1 of 8" });
  await later({ state: "CLOSED" });
  // The board is current without GitHub, and the PRs keep the time of their last answer.
  expect(valueOf(upkeep.freshness())).toEqual({ tried: clock.now, record: clock.now, claims: clock.now, pulls: answered, pullsProblem: "origin unreachable" });
  origin.githubDown = false;
  await later({ state: "MERGED" });
  await later({ state: "MERGED" });
  // What GitHub has when it is read for the first time is no news.
  expect(pullEvents(hub)).toEqual(["PR #7 (feat/pr-7) was approved.", "PR #7 (feat/pr-7) is no longer held.", "PR #7 (feat/pr-7) was merged."]);
});

test("CI that turns red is saved with a new time and is nobody's news", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { origin, later, clock } = keeper(hub);
  origin.ci.set(7, "SUCCESS");
  await later({});
  const before = eventsOf(hub);
  origin.ci.set(7, "FAILURE");
  await later({});
  expect(pullRow(hub)).toEqual({ at: clock.now, answer: expect.stringContaining('"conclusion":"FAILURE"') });
  expect(eventsOf(hub)).toEqual(before);
});

test("an open PR that is in neither of GitHub's lists is asked for by its number", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { origin, later, ports } = keeper(hub);
  await later({});
  expect(ports.calls.pulls).toBe(1);
  origin.unlisted.add(7);
  await later({ state: "MERGED" });
  await later({ state: "MERGED" });
  expect(pullEvents(hub)).toEqual(["PR #7 (feat/pr-7) was merged."]);
});

test("a second look gets data that is newer than the first, also when another session is at it, or says that it didn't", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { origin, clock, ports, upkeep } = keeper(hub);
  origin.write("taras", "join tags", { "specs/tags/spec.json": "1" });
  expect(await upkeep.refresh({ every: 15_000 })).toBeTrue();
  const first = clock.now;
  clock.now += 1_000;
  expect(await upkeep.refresh({ every: 15_000 })).toBeTrue();
  expect(ports.calls.remote).toBe(1);

  // The other session began before the first look, so its round doesn't count.
  const lease = valueOf(bookkeeping.takeLease(hub, `sync ${PROJECT}`, "another session", clock.now, LEASE))!;
  ports.pause = async (ms) => {
    clock.now += ms;
    bookkeeping.markTried(hub, PROJECT, first);
    bookkeeping.giveBackLease(hub, lease);
  };
  expect(await upkeep.refresh({ every: 15_000, after: first })).toBeFalse();
  expect(await upkeep.refresh({ every: 15_000, after: first, patience: 5_000 })).toBeTrue();
  expect(ports.calls.remote).toBe(2);

  // Nobody waits for one that was killed in the middle of its round.
  valueOf(bookkeeping.takeLease(hub, `sync ${PROJECT}`, "process 4194305", clock.now, LEASE));
  clock.now += 1_000;
  expect(await upkeep.refresh({ every: 15_000, after: clock.now - 1 })).toBeTrue();
  expect(ports.calls.remote).toBe(3);

  origin.offline = true;
  clock.now += 1_000;
  expect(await upkeep.refresh({ every: 15_000, after: clock.now - 1, patience: 5_000 })).toBeFalse();
});

test("the tip of a cloud worker's branch is kept with when it was first seen, and only a round that read it counts as a look", () => {
  const { home, hub, origin, whole, begin } = board();
  using _ = home;
  const seen = () => valueOf(pushedBranch(hub, PROJECT, "cloud/tags-4-1a2b3c4d"));
  expect(seen()).toEqual({ readAt: 1 });
  origin.cloud.set("cloud/tags-4-1a2b3c4d", "c1");
  whole(5);
  whole(9);
  expect(seen()).toEqual({ tip: "c1", since: 5, readAt: 9 });
  const before = valueOf(newestEvent(hub));
  origin.cloud.set("cloud/tags-4-1a2b3c4d", "c2");
  const lost = begin(12);
  lost.end();
  valueOf(bookkeeping.takeLease(hub, "sync", "somebody else", 13, LEASE));
  expect(lost.store()).toBeDefined();
  expect(seen()).toEqual({ tip: "c1", since: 5, readAt: 9 });
  whole(100_000);
  expect(seen()).toEqual({ tip: "c2", since: 100_000, readAt: 100_000 });
  expect(eventsOf(hub, before)).toEqual([{ kind: "branch-moved", text: "New commits on cloud/tags-4-1a2b3c4d" }]);
});
