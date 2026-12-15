import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ManagedTickEvidence } from "./support/crew/managed-tick";
import { readWorkerReservations } from "../crew/reservations";
import { legacyClaudeRef } from "../sessions/own";
import { questionDoc } from "./record-factories";
import { createTree, type Tree } from "./tree";
import { worldFixture } from "./crew-world-schedule-fixture";
import { fixture, lanes, offer, run, unwrap, world } from "./crew-tick-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("managed-tick-"); });
afterEach(() => tree.cleanup());

test("an inconsistent selection cannot grant auto to a held babysitter", async () => {
  const job = { ...offer("a", "A", "babysit"), hold: false };
  const sample = world(job);
  const f = fixture(tree, sample);
  const read = f.ports.read;
  f.ports.read = async (...args) => {
    const result = await read(...args);
    if (result.ok && result.value.selection) result.value.selection.hold = true;
    return result;
  };
  expect((await f.tick()).map(a => a.state)).toEqual(["refused"]);
  expect(f.holds).toEqual([]);
});

test("a matching legacy overseer can still start a reviewed automatic babysitter", async () => {
  const sample = world({ ...offer("alpha", "A", "babysit"), hold: false });
  sample.run.overseer = "owner";
  const f = fixture(tree, sample);
  f.input.expected.owner.session = legacyClaudeRef(sample.run.overseer);
  expect((await f.tick()).map(a => a.state)).toEqual(["owned"]);
  expect(f.holds).toEqual([false]);
});

test("two repositories cannot race for the last machine slot", async () => {
  const root = join(tree.root, "other");
  mkdirSync(root);
  const a = fixture(tree, world(offer("a")));
  const b = fixture(tree, world(offer("b")), root);
  a.capacity.otherMachineWorkers = b.capacity.otherMachineWorkers = 5;
  await Promise.all([a.tick(), b.tick()]);
  expect([...a.launched, ...b.launched]).toHaveLength(1);
});

test("pending approvals block the affected phase and its PR, leaving other lanes and specs available", async () => {
  const sample = lanes();
  sample.questions = [{ ...questionDoc({ kind: "gate", about: "alpha#1A:1a.1" }), spec: "alpha", version: "v1" }];
  sample.authorizedOffers = [...sample.authorizedOffers, offer("alpha", "default", "babysit")];
  const f = fixture(tree, sample);
  await f.tick();
  expect(f.launched.map(r => r.target.id)).toEqual(["3"]);
  const board = world(offer("blocked", "default", "babysit"), offer("allowed", "default", "babysit"));
  board.run.unanswered = [{ spec: "blocked", phase: "1", id: "q1" }];
  const g = fixture(tree, board);
  await g.tick();
  expect(g.launched.map(r => r.target.spec)).toEqual(["allowed"]);
});

test("each attempted launch rechecks run, owner, caps, same-repository legacy lanes and freshness", async () => {
  const changes: ((evidence: ManagedTickEvidence) => void)[] = [
    e => { e.world.run.spec = "alpha"; },
    e => { e.world.run.overseer = e.current.owner.session.id; },
    e => { e.caller = { ...e.caller, machine: "remote" }; },
    e => { e.caps = { ...e.caps, workers: 2 }; },
    e => { e.sample = "stale"; },
    e => { e.legacy = [{ title: "alpha execute 2", repository: e.current.repository, run: "other", machine: "mac", state: "unknown" }]; },
  ];
  for (const change of changes) {
    const f = fixture(tree, world(offer("alpha")));
    const read = f.ports.read;
    f.ports.read = async (nonce, verify, request) => {
      const result = await read(nonce, verify, request);
      if (request && result.ok) change(result.value);
      return result;
    };
    expect((await f.tick()).map(a => a.state)).toEqual(["refused"]);
    expect(f.launched).toEqual([]);
    expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([]);
  }
});

test("a replaced machine token prevents reservation, preserves its successor and leaves babysitters independent", async () => {
  const f = fixture(tree, world(offer("alpha"), offer("beta", "A", "babysit")));
  const read = f.ports.read;
  f.ports.read = async (nonce, verify, request) => {
    const result = await read(nonce, verify, request);
    if (request?.target.kind === "execute") tree.write("crew-capacity.lock", "other");
    return result;
  };
  expect((await f.tick()).map(a => a.state)).toEqual(["refused", "owned"]);
  expect(readFileSync(join(tree.root, "crew-capacity.lock"), "utf8")).toBe("other");
  expect(f.launched.map(r => r.target.kind)).toEqual(["babysit"]);
});

test("an overlapping tick and fresh controller see a lost launch holding the same machine slot", async () => {
  const primary = fixture(tree, world(offer("alpha")));
  const overlap = fixture(tree, world(offer("alpha")));
  const root = join(tree.root, "other");
  mkdirSync(root);
  const second = fixture(tree, world(offer("beta")), root);
  second.capacity.otherMachineWorkers = 5;
  const read = second.ports.read;
  second.ports.read = async (...args) => {
    const result = await read(...args);
    const saved = unwrap(await readWorkerReservations(primary.ctx));
    if (result.ok) result.value.otherRepositoryReservations = saved.map(w => "handle" in w ? w.handle.reservation : w.reservation);
    return result;
  };
  const observations: string[][] = [];
  primary.ports.launch = async () => {
    observations.push((await overlap.tick()).map(a => a.state), (await second.tick()).map(a => a.state));
    return undefined;
  };
  expect((await primary.tick()).map(a => a.state)).toEqual(["outcome-unknown"]);
  expect(observations).toEqual([[], []]);
  expect(await overlap.tick()).toEqual([]);
  expect(await second.tick()).toEqual([]);
  expect([...overlap.launched, ...second.launched]).toEqual([]);
});

test("changed installation evidence after the final sample prevents the reservation write", async () => {
  const f = fixture(tree, world(offer("alpha")));
  const { sample } = worldFixture(tree);
  const read = f.ports.read;
  let fenced = 0;
  f.ports.read = async (nonce, verify, request) => {
    const result = await read(nonce, verify, request);
    if (request && result.ok) {
      result.value.observation = { ...sample, sample: nonce, exclusive: {
        sample: nonce, source: request.source, current() { fenced++; return false; },
      } };
    }
    return result;
  };
  expect((await f.tick()).map(a => a.state)).toEqual(["refused"]);
  expect(fenced).toBe(1);
  expect(f.launched).toBeEmpty();
  expect(unwrap(await readWorkerReservations(f.ctx))).toBeEmpty();
});
