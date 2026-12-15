import { afterEach, beforeEach, expect, test } from "bun:test";
import { managedTick } from "./support/crew/managed-tick";
import type { ManagedTickWorld } from "../crew/managed-tick-picks";
import { readWorkerReservations, reserveWorker } from "../crew/reservations";
import { specLayout } from "../pr/groups";
import { specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { createTree, type Tree } from "./tree";
import { fixture, lanes, offer, run, unwrap, world } from "./crew-tick-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("managed-tick-"); });
afterEach(() => tree.cleanup());

test("board respects spec crews, lane mode, busy trees, parked work, ownership and explicit PR holds", async () => {
  const sample = world(...["overseen", "lane", "busy", "parked", "other", "held", "open"].map(s => offer(s)),
    offer("overseen", "A", "babysit"), { ...offer("other", "A", "babysit"), owner: "taras" },
    offer("held", "A", "babysit"), offer("approved", "B", "babysit"));
  sample.otherRuns = [run({ spec: "overseen", state: "paused" }), run({ spec: "open", state: "finished" })];
  const lane = specFixture("lane", { phases: [phaseState({ edges: phaseEdges({ pr: "A" }) })] }).state;
  sample.layouts = new Map(sample.layouts).set("lane", specLayout(lane, { cutFrom: "abc", shipAlone: [] }));
  sample.run.unanswered = [{ spec: "parked", phase: "1", id: "q1" }];
  sample.ready = sample.ready.map(row => row.spec === "busy" ? { ...row, treeBusy: "busy" }
    : row.spec === "other" ? { ...row, owner: "taras" } : row);
  sample.held = [offer("held").request.target, offer("held", "a", "babysit").request.target];
  const { tick, launched, holds } = fixture(tree, sample);
  expect((await tick()).map(a => a.state)).toEqual(["owned", "owned"]);
  expect(launched.map(r => r.target.spec)).toEqual(["open", "approved"]);
  expect(holds).toEqual([false, true]);
  expect(await tick()).toEqual([]);
});

test("one-spec crews reuse lane selection and wait on unclosed legacy dependencies", async () => {
  const sample = lanes();
  sample.run.launched.push({ id: "old", title: "alpha execute 1A", at: "then" });
  const { tick, launched } = fixture(tree, sample);
  await tick();
  expect(launched.map(r => r.target.id)).toEqual(["3"]);
});

test("lost launch acknowledgement holds its lane, capacity and dependent work across a restart", async () => {
  const sample = lanes();
  const first = fixture(tree, sample);
  const persisted: boolean[] = [];
  first.ports.launch = async reservation => {
    const workers = unwrap(await readWorkerReservations(first.ctx));
    persisted.push(workers.some(w => w.state === "starting" && w.reservation.launchKey === reservation.launchKey));
    throw Error("lost acknowledgement");
  };
  expect((await first.tick()).map(a => a.state)).toEqual(["outcome-unknown", "outcome-unknown", "refused"]);
  expect(persisted).toEqual([true, true]);
  const second = fixture(tree, sample);
  expect(await second.tick()).toEqual([]);
  expect(unwrap(await readWorkerReservations(second.ctx)).map(w => w.state)).toEqual(["outcome-unknown", "outcome-unknown"]);
});

test("worker and babysitter caps apply independently after legacy jobs and unconfirmed reservations", async () => {
  const sample = world(offer("a"), offer("b"), offer("c"), offer("d", "A", "babysit"), offer("e", "B", "babysit"));
  sample.run.launched.push({ id: "old", title: "legacy execute 1", at: "then" });
  const { ctx, launched, tick } = fixture(tree, sample);
  unwrap(await reserveWorker(ctx, offer("held").request));
  await tick();
  expect(launched.map(r => [r.target.spec, r.slot])).toEqual([["a", 2], ["d", 1]]);
  expect(await tick()).toEqual([]);
});

test("machine saturation does not consume the babysitter budget", async () => {
  const { tick, capacity, launched } = fixture(tree, world(offer("a"), offer("b", "A", "babysit")));
  capacity.otherMachineWorkers = 6;
  await tick();
  expect(launched.map(r => r.target.kind)).toEqual(["babysit"]);
});

test("a PR hold blocks its phases, and an unclosed phase blocks its babysitter even in another checkout", async () => {
  const sample = world(offer("a"), offer("b", "default", "babysit"), offer("c"));
  sample.held = [offer("a", "DEFAULT", "babysit").request.target, offer("b").request.target];
  const { tick, launched } = fixture(tree, sample);
  await tick();
  expect(launched.map(r => r.target.spec)).toEqual(["c"]);
});

test("even unrelated targets cannot use the checkout of an uncertain launch", async () => {
  const second = offer("second");
  second.request.cwd = offer("first").request.cwd;
  const { tick, ports } = fixture(tree, world(offer("first"), second));
  ports.launch = async () => undefined;
  expect((await tick()).map(a => a.state)).toEqual(["outcome-unknown", "refused"]);
  expect(await tick()).toEqual([]);
});

test("pause, unknown state, stand-down, finished and no-launch preserve pending work", async () => {
  const sample = world(offer("a"), offer("b", "A", "babysit"));
  const { ctx, tick, input, ports } = fixture(tree, sample);
  const held = unwrap(await reserveWorker(ctx, offer("held").request));
  for (const state of ["future", undefined]) {
    sample.run.state = state;
    expect((await managedTick(input, ports)).ok).toBeFalse();
  }
  for (const state of ["paused", "stood-down", "finished"]) {
    sample.run.state = state;
    expect(await tick()).toEqual([]);
  }
  sample.run.state = "running";
  sample.noLaunch = true;
  expect(await tick()).toEqual([]);
  expect(unwrap(await readWorkerReservations(ctx))).toEqual([held]);
});

test("fresh owner, ship mode, paused or held evidence invalidates a tentative offer before reservation", async () => {
  for (const change of [
    (sample: ManagedTickWorld) => { sample.run.runner = "taras"; },
    (sample: ManagedTickWorld) => { sample.authorizedOffers = [{ ...offer("a"), owner: "taras" }]; },
    (sample: ManagedTickWorld) => { sample.authorizedOffers = [{ ...offer("a"), hold: true }]; },
    (sample: ManagedTickWorld) => { sample.run.state = "paused"; },
    (sample: ManagedTickWorld) => { sample.held = [offer("a").request.target]; },
  ]) {
    const sample = world(offer("a"));
    const { tick, ctx, launched, ports } = fixture(tree, sample);
    const read = ports.read;
    ports.read = async (nonce, verify, request) => {
      if (request) change(sample);
      return read(nonce, verify, request);
    };
    expect((await tick()).map(a => a.state)).toEqual(["refused"]);
    expect(launched).toEqual([]);
    expect(unwrap(await readWorkerReservations(ctx))).toEqual([]);
  }
});

test("a second controller cannot take a different phase in the same lane after a reservation", async () => {
  const first = fixture(tree, lanes());
  const other = lanes();
  other.ready = other.ready.filter(row => row.phase === "2");
  const second = fixture(tree, other);
  const launch = first.ports.launch;
  first.ports.launch = async (reservation, hold) => {
    expect(await second.tick()).toEqual([]);
    return launch(reservation, hold);
  };
  const results = await first.tick();
  expect(results.map(a => a.state)).toEqual(["owned", "owned", "refused"]);
  expect(results.at(-1)).toMatchObject({ state: "refused", target: { id: "4" }, reason: "crew selection changed" });
  expect(first.launched.map(r => r.target.id)).toEqual(["1a", "3"]);
  expect(second.launched).toEqual([]);
});

test("only proved non-creation frees a slot and no target is attempted twice in the tick", async () => {
  const { tick, ctx, ports } = fixture(tree, world(offer("a"), offer("b")));
  ports.launch = async reservation => reservation.target.spec === "a"
    ? { kind: "not-created", reservation }
    : { kind: "not-created", reservation: { ...reservation, launchKey: "stale" } };
  expect((await tick()).map(a => a.state)).toEqual(["not-created", "outcome-unknown"]);
  expect(unwrap(await readWorkerReservations(ctx))).toHaveLength(1);
});

test("lost authority after launch stops this tick and retains the starting reservation", async () => {
  const { tick, ports, capacity, ctx } = fixture(tree, world(offer("a"), offer("b")));
  ports.launch = async () => {
    capacity.generation = "replacement";
    return undefined;
  };
  expect((await tick()).map(a => a.state)).toEqual(["unconfirmed"]);
  capacity.generation = "one";
  expect(unwrap(await readWorkerReservations(ctx)).map(w => w.state)).toEqual(["starting"]);
});

test("the preview counts a local reservation alongside five foreign jobs", async () => {
  const { ctx, tick, capacity, launched } = fixture(tree, world(offer("a")));
  unwrap(await reserveWorker(ctx, offer("held").request));
  capacity.otherMachineWorkers = 5;
  expect(await tick()).toEqual([]);
  expect(launched).toBeEmpty();
});
