import { expect, test } from "bun:test";
import { wrongNow } from "./checks";
import { computer } from "./computer";
import { act, apply, type Event } from "./events";
import { play } from "./play";
import { ALPHA } from "./story";

// #177, seed 448840156, case 288.
const replacementBeforePush: Event[] = [
  { what: "own session", crew: ALPHA },
  { what: "session", which: 0, does: "claims" },
  { what: "whole tick", crew: ALPHA },
  { what: "take away", crew: ALPHA },
  { what: "go on", which: 0, luck: "good" },
  { what: "session", which: 0, does: "dies" },
  { what: "session", which: 0, does: "leaves edits" },
  { what: "whole tick", crew: ALPHA },
  { what: "by hand", which: 0 },
];

async function beforePlacement() {
  const world = computer();
  for (const step of replacementBeforePush) await apply(world, step);
  const { jobs, hosts, store, origin } = world;
  const taking = jobs.waiting()[0]!;
  expect(taking.call).toBe("take alpha execute 2 away");
  const person = hosts.sessions.find(session => session.id === taking.by)!;
  const phase = world.plan.find(phase => phase.spec === "alpha" && phase.id === "2")!;
  const original = store.read().workers.find(row => row.target === "2" && row.state === "ended")!;
  const replacement = store.read().workers.find(row => row.target === "2" && row.state === "started")!;
  expect(replacement.session).not.toBe(original.session);
  expect(origin.refs.has("alpha/2")).toBeFalse();
  await jobs.advance(taking.id);
  expect(taking.call).toBe("change the rows");
  const claim = origin.refs.get("alpha/2")!;
  expect(claim.claim.sessionId).toBe(person.id);
  function stillWaiting() {
    expect(wrongNow(world)).toEqual([]);
    expect(store.read().workers).toContainEqual(replacement);
    expect(hosts.sessions.find(session => session.id === replacement.session)).toMatchObject({ title: replacement.title, life: "working" });
    expect(phase).toMatchObject({ edits: 3, editedBy: { session: original.session } });
    expect(origin.refs.get("alpha/2")).toEqual(claim);
    expect(store.read().claims).toContainEqual(expect.objectContaining({ spec: "alpha", phase: "2", session: person.id, sha: claim.sha }));
  }
  stillWaiting();
  return { world, taking, person, phase, replacement, claim, stillWaiting };
}

test("a delayed claim leaves the unclaimed replacement at work until a fresh request", async () => {
  const { world, taking, person, stillWaiting, claim, replacement } = await beforePlacement();
  await world.jobs.finish(taking.id);
  stillWaiting();
  act(world, person, "claims");
  const rows = world.store.read().workers.filter(row => row.target === "2");
  expect(rows.find(row => row.id === replacement.id)).toMatchObject({ state: "ended", closing: { takenOver: true } });
  expect(rows.filter(row => row.state === "started")).toMatchObject([{ session: person.id, claimedAt: world.now() }]);
  expect(world.origin.refs.get("alpha/2")).toEqual(claim);
  expect(wrongNow(world)).toEqual([]);
});

test("case 288 recovers when the next action after the delayed takeover is to finish", async () => {
  await play(computer(), replacementBeforePush, { apply });
});

test("after claim loss neither a retry nor the delayed callback can displace the new owner", async () => {
  const { world, person, taking, replacement, phase } = await beforePlacement();
  world.giveClaimBack(person);
  const worker = world.hosts.sessions.find(session => session.id === replacement.session)!;
  expect(world.takeClaim(worker)).toBeTrue();
  const claim = world.origin.refs.get("alpha/2")!;
  expect(claim.claim.sessionId).toBe(worker.id);
  const before = world.store.read();
  expect(world.takeClaim(person)).toBeFalse();
  await world.jobs.finish(taking.id);
  expect(world.store.read()).toEqual(before);
  expect(world.origin.refs.get("alpha/2")).toEqual(claim);
  expect(phase.edits).toBe(3);
  expect(worker).toMatchObject({ title: replacement.title, life: "working" });
  expect(wrongNow(world)).toEqual([]);
});

test("retries before a delayed callback keep one place and the original claim", async () => {
  const { world, person, taking, claim, phase } = await beforePlacement();
  expect(world.takeClaim(person)).toBeTrue();
  const before = world.store.read();
  world.pass(1000);
  expect(world.takeClaim(person)).toBeTrue();
  await world.jobs.finish(taking.id);
  expect(world.store.read()).toEqual(before);
  expect(world.origin.refs.get("alpha/2")).toEqual(claim);
  expect(phase.edits).toBe(3);
  expect(wrongNow(world)).toEqual([]);
});
