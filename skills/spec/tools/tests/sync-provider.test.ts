import { expect, test } from "bun:test";
import { bookkeeping } from "../hub/change";
import { eventsAfter } from "../hub/events";
import type { Hub } from "../hub/open";
import { upkeepOn } from "../sync/keep-current";
import { fakeOrigin, originPorts, pullReading } from "./fake-origin";
import { hubFolder, valueOf } from "./hub-fixture";
const PROJECT = "p";
const LEASE = 45_000;
const eventsOf = (hub: Hub, seq = 0) => valueOf(eventsAfter(hub, { hub: hub.id, seq })).events.map(({ seq: _seq, at: _at, project: _project, ...event }) => event);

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
  expect(valueOf(upkeep.freshness())).toEqual({ tried: clock.now, record: clock.now, claims: clock.now, pulls: answered, left: clock.now, pullsProblem: "origin unreachable" });
  origin.githubDown = false;
  await later({ state: "MERGED" });
  await later({ state: "MERGED" });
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

  valueOf(bookkeeping.takeLease(hub, `sync ${PROJECT}`, "process 4194305", clock.now, LEASE));
  clock.now += 1_000;
  expect(await upkeep.refresh({ every: 15_000, after: clock.now - 1 })).toBeTrue();
  expect(ports.calls.remote).toBe(3);

  origin.offline = true;
  clock.now += 1_000;
  expect(await upkeep.refresh({ every: 15_000, after: clock.now - 1, patience: 5_000 })).toBeFalse();
});
