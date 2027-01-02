import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import * as fc from "fast-check";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimsOf } from "../../claims/claim-store";
import type { Hub } from "../../hub/open";
import { hubFolder, valueOf } from "../hub-fixture";
import { withSettings } from "../tree";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { PHASES, SPECS, TASKS, type ClaimTrouble, type Trouble } from "./shared-origin";
import { SESSIONS, twoPeople, type TwoPeople } from "./two-people";
import { notSent, vanished, workLeft } from "./folders";
import { notKept, wrongAtTheEnd, wrongNow } from "./two-people-checks";

const who = fc.constantFrom(...SESSIONS), at = fc.record({ spec: fc.constantFrom(...SPECS), phase: fc.constantFrom(...PHASES) });
const trouble = fc.constantFrom<Trouble>("lost", "late", "dies");
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ does: fc.constant("ticks" as const), who, at, task: fc.constantFrom(...TASKS), lane: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("adds" as const), who, at }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("takes" as const), who, at, over: fc.boolean() }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constantFrom("releases" as const, "closes" as const), who, at }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("looks" as const), who }) },
  { weight: 14, arbitrary: fc.record({ does: fc.constant("goes on" as const), which: fc.nat(5) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("all go on" as const) }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("time" as const), ms: fc.constantFrom(5_000, 60_000, 300_000, 3_600_000) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("board trouble" as const), trouble }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constant("claim trouble" as const), trouble: fc.constantFrom<ClaimTrouble>("lost", "late", "dies", "dies first") }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("late pushes arrive" as const) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("line" as const), who }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("loses its sender" as const), who }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constantFrom("forgets the board" as const, "rewrites the branch" as const), who }) },
  { weight: 6, arbitrary: fc.record({ does: fc.constantFrom("edits" as const, "edits another file" as const, "commits one file" as const, "commits" as const, "commits" as const, "ends a turn" as const, "ends a turn" as const, "ends a turn" as const, "merges" as const, "commits a key" as const), who }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("starts again" as const), who }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constantFrom("loses its folder" as const, "throws its edits away" as const), who }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("work trouble" as const), lost: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("PR" as const), state: fc.constantFrom("draft" as const, "in review" as const, "merged" as const, undefined) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("release" as const), state: fc.constantFrom("asked" as const, "sealed" as const, "sealed" as const, undefined) }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

async function play(world: TwoPeople, step: Step) {
  switch (step.does) {
    case "ticks": return void world.save(step.who, step.at, { task: step.task, branch: `feat/${step.at.spec}${step.lane ? "-pr-a" : ""}` });
    case "adds": return void world.save(step.who, step.at, "adds a task");
    case "takes": return world.take(step.who, step.at, step.over);
    case "releases": return world.release(step.who, step.at);
    case "closes": return world.close(step.who, step.at);
    case "looks": return void await world.computers[step.who.on].look();
    case "goes on": return world.jobs.advance(world.jobs.waiting()[step.which % Math.max(1, world.jobs.waiting().length)]?.id ?? "");
    case "all go on": return world.letRun();
    case "time": return world.pass(step.ms);
    case "board trouble": return void (world.origin.trouble.board = step.trouble);
    case "claim trouble": return void (world.origin.trouble.claims = step.trouble);
    case "late pushes arrive": return world.origin.arrive();
    case "line": { const { line } = world.computers[step.who.on]; return void (line.offline = !line.offline); }
    case "loses its sender": return void (world.computers[step.who.on].line.losesSender = true);
    case "forgets the board": return world.computers[step.who.on].forgetBoard();
    case "rewrites the branch": return world.rewriteBranch(step.who);
    case "edits": case "edits another file": return world.computers[step.who.on].folders.edit(step.who.id, step.does === "edits" ? "a" : "b");
    case "commits one file": return world.computers[step.who.on].folders.commit(step.who.id, false, "a");
    case "loses its folder": return world.computers[step.who.on].folders.remake(step.who.id);
    case "throws its edits away": return world.computers[step.who.on].folders.throwAway(step.who.id);
    case "commits": case "commits a key": return world.computers[step.who.on].folders.commit(step.who.id, step.does === "commits a key");
    case "merges": return world.computers[step.who.on].folders.merge(step.who.id);
    case "starts again": return world.computers[step.who.on].folders.startAgain(step.who.id);
    case "ends a turn": return world.computers[step.who.on].endTurn(step.who.id);
    case "work trouble": return void (world.origin.trouble.work = step.lost ? "lost" : "dies");
    case "PR": return world.openPr(step.state);
    case "release": return world.origin.release(step.state);
  }
}

let homes: ReturnType<typeof hubFolder>[] = [], hubs: readonly [Hub, Hub], runs = 0;
beforeAll(() => {
  homes = [hubFolder(), hubFolder()];
  hubs = [homes[0]!.open(), homes[1]!.open()];
  mkdirSync(join(homes[0]!.root, "docs/specs/_playbook"), { recursive: true });
  withSettings({ write: (path, text) => writeFileSync(join(homes[0]!.root, path), text) });
});
afterAll(() => {
  setSystemTime();
  for (const home of homes) home[Symbol.dispose]();
});

// Every run is a project of its own in the same two files. Both computers have read the board.
async function started(before: (world: TwoPeople) => void = () => {}) {
  const world = twoPeople(hubs, homes[0]!.root, `project-${++runs}`);
  before(world);
  await look(world);
  return world;
}

// Later than any look before, on both computers, and everything that comes of it.
async function look(world: TwoPeople): Promise<void> {
  world.pass(61_000);
  for (const computer of world.computers) await computer.look();
  await world.letRun();
}

test("whatever two people save and claim lands once, in order, and nobody is told anything that isn't so", async () => {
  const story = fc.record({ isSealed: fc.boolean(), steps: fc.array(step, { minLength: 5, maxLength: 40, size: "max" }) });
  await holdsInEveryOrder(story, async ({ isSealed, steps }) => {
    const world = await started(({ origin }) => { if (isSealed) origin.release("sealed"); });
    for (const each of steps) {
      await play(world, each);
      expect(wrongNow(world)).toEqual([]);
    }
    expect(await calmDown(world)).toEqual([]);
  }, sameOrdersEveryTime ? 40 : 150);
}, LONG_SEARCH_MS);

// Taken, and origin has heard of it.
async function takeAndSend(world: TwoPeople, ...taking: Parameters<TwoPeople["take"]>): Promise<void> {
  await world.take(...taking);
  await world.letRun();
}

const [ANTON, other, TARAS] = SESSIONS, ALPHA = { spec: "alpha", phase: "1" } as const, BETA = { spec: "beta", phase: "1" } as const;

test.each([false, true])("one phase copies a commit before another pushes it from the same folder (lost edit: %s)", async (lostEdit) => {
  const world = await started(), { origin, computers: [mac] } = world;
  await world.take(other, { spec: "alpha", phase: "2" }, false);
  await takeAndSend(world, other, ALPHA, false);
  origin.release("sealed");
  await look(world);
  await takeAndSend(world, other, ALPHA, false);
  expect(origin.holderOf(ALPHA)).toBeUndefined();
  if (lostEdit) mac.folders.edit(other.id, "b");
  mac.folders.commit(other.id, false, "a");
  const folder = mac.folders.of(other.id), unsaved = { ...folder.edits };
  if (lostEdit) {
    mac.endTurn(other.id);
    for (let step = 0; step < 6 && !origin.copies.size; step++) await play(world, { does: "goes on", which: 0 });
    expect(origin.copies.size).toBe(1);
    mac.folders.throwAway(other.id);
  }
  expect(await calmDown(world)).toEqual([]);
  expect(origin.branches.get(folder.branch)).toEqual(folder.commits);
  expect([...origin.copies.values()].map(({ edits }) => edits)).toEqual(lostEdit ? [unsaved] : []);
});

const inFolder = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom("edits" as const, "edits another file" as const, "commits one file" as const, "commits" as const, "commits a key" as const, "throws its edits away" as const, "loses its folder" as const) },
  { weight: 7, arbitrary: fc.constantFrom("ends a turn" as const, "all go on" as const) },
  { weight: 2, arbitrary: fc.constantFrom("work trouble" as const, "line" as const, "goes on" as const) },
  { weight: 3, arbitrary: fc.constantFrom("its PR is merged" as const, "starts again" as const, "starts again" as const) },
);

test("whatever becomes of a folder, edits that were copied stay on origin until they are committed", async () => {
  await holdsInEveryOrder(fc.record({ steps: fc.array(inFolder, { minLength: 5, maxLength: 30, size: "max" }), inReview: fc.boolean(), lost: fc.boolean() }), async ({ steps, inReview, lost }) => {
    const world = await started();
    await world.take(ANTON, ALPHA, false);
    if (inReview) world.openPr("in review");
    for (const does of steps) {
      await play(world, does === "work trouble" ? { does, lost } : does === "all go on" ? { does } : does === "its PR is merged" ? { does: "PR", state: "merged" } : does === "goes on" ? { does, which: 0 } : { does, who: ANTON });
      expect(wrongNow(world)).toEqual([]);
    }
    expect(await calmDown(world)).toEqual([]);
  }, sameOrdersEveryTime ? 40 : 150);
}, LONG_SEARCH_MS);

test("while a release holds the branch, a tick on it holds only what touches its phase, and its session can hand off", async () => {
  const world = await started();
  await takeAndSend(world, ANTON, ALPHA, false);
  world.origin.release("sealed");
  world.save(ANTON, ALPHA, { task: "1", branch: "feat/alpha" });
  world.save(ANTON, ALPHA, "adds a task");
  world.save(ANTON, { spec: "alpha", phase: "2" }, { task: "1", branch: "feat/alpha-pr-a" });
  world.save(ANTON, BETA, { task: "1", branch: "feat/beta" });
  await world.letRun();
  expect(leftOn(world).map(({ unsent }) => unsent.map(({ command }) => command))).toEqual([["tick", "task"], []]);
  await world.release(ANTON, ALPHA);
  await world.letRun();
  expect(world.origin.holderOf(ALPHA)).toBeUndefined();
  expect(await calmDown(world)).toEqual([]);
});

test("a phase is given back only once the board has what its session did", async () => {
  const world = await started();
  await takeAndSend(world, ANTON, BETA, false);
  world.save(ANTON, BETA, { task: "1", branch: "feat/beta" });
  await world.release(ANTON, BETA);
  expect(world.origin.holderOf(BETA), "its tick has still to go").toBeDefined();
  await world.letRun();
  expect([world.origin.holderOf(BETA), world.origin.markers().length, wrongNow(world)]).toEqual([undefined, 1, []]);
});

test("closing waits for nothing: offline the phase stays, and once origin is back it goes after the change and the commit", async () => {
  const world = await started(), { origin, computers: [mac] } = world;
  await world.take(ANTON, BETA, false);
  await world.letRun();
  mac.line.offline = true;
  mac.folders.commit(ANTON.id, false);
  world.save(ANTON, BETA, { task: "1", branch: "feat/beta" });
  await world.close(ANTON, BETA);
  await world.letRun();
  expect([origin.holderOf(BETA)?.claim.sessionId, origin.markers()]).toEqual([ANTON.id, []]);
  mac.line.offline = false;
  await look(world);
  expect([origin.holderOf(BETA), origin.markers().length, origin.branches.get("feat/alpha")?.length, wrongNow(world)]).toEqual([undefined, 1, 1, []]);
  expect(await calmDown(world)).toEqual([]);
});

test("the next session on this computer goes on with a phase that is still on its way back, and nobody else sees it free", async () => {
  const world = await started(), { origin } = world, freed: string[] = [], was = origin.freed;
  origin.freed = (claim) => { freed.push(claim.claim.sessionId); was(claim); };
  await world.take(ANTON, BETA, false);
  world.save(ANTON, BETA, { task: "1", branch: "feat/beta" });
  await world.close(ANTON, BETA);
  await world.take(other, BETA, false);
  await world.letRun();
  expect([origin.holderOf(BETA)?.claim.sessionId, freed, wrongNow(world)]).toEqual([other.id, [], []]);
  expect(await calmDown(world)).toEqual([]);
});

test("a phase is given back without an answer from origin, and what is in its folder leaves once origin is back", async () => {
  const world = await started(), { origin, computers: [mac] } = world;
  await takeAndSend(world, ANTON, BETA, false);
  mac.folders.edit(ANTON.id);
  mac.line.offline = true;
  await world.release(ANTON, BETA);
  expect([world.told.lastWord(ANTON.id, BETA), origin.holderOf(BETA)?.claim.sessionId]).toEqual(["going", ANTON.id]);
  mac.line.offline = false;
  await world.letRun();
  expect([origin.holderOf(BETA), origin.copies.size]).toEqual([undefined, 1]);
  expect(await calmDown(world)).toEqual([]);
});

test.each(["dies", "dies first", "lost", "late"] as const)("a sender whose push of a claim goes wrong (%s) leaves it to the next one, and nobody else gets the phase", async (trouble) => {
  const world = await started();
  world.origin.trouble.claims = trouble;
  await takeAndSend(world, ANTON, ALPHA, false);
  await world.take(other, ALPHA, false);
  expect(world.told.lastWord(other.id, ALPHA)).toBe("not theirs");
  world.origin.arrive();
  world.pass(3 * 60_000);
  await look(world);
  await look(world);
  expect([world.origin.holderOf(ALPHA)?.claim.sessionId, wrongAtTheEnd(world)]).toEqual([ANTON.id, []]);
});

test("two people tick the same task: the first one on the board has it, and the other hears why theirs was not kept", async () => {
  const world = await started();
  world.save(ANTON, ALPHA, { task: "1", branch: "feat/alpha" });
  world.save(TARAS, ALPHA, { task: "1", branch: "feat/alpha" });
  await world.letRun();
  expect(world.origin.markers()).toHaveLength(1);
  expect(world.computers.flatMap((computer) => notKept(world, computer)).map(({ text }) => text)).toEqual([expect.stringContaining("1.1 was closed")]);
  expect(await calmDown(world)).toEqual([]);
});

test("commits go to their branch and edits to a copy, a PR in review gets neither, and a finished phase keeps no copy", async () => {
  const world = await started(), { origin, computers: [mac] } = world, there = () => [origin.branches.get("feat/alpha")?.length ?? 0, [...origin.copies.values()].map(({ edits, commits }) => [Object.keys(edits).length > 0, commits.length])];
  const turn = async (...does: ("edit" | "commit")[]) => {
    for (const each of does) if (each === "edit") mac.folders.edit(ANTON.id); else mac.folders.commit(ANTON.id, false);
    mac.endTurn(ANTON.id);
    await world.letRun();
    return there();
  };
  await world.take(ANTON, ALPHA, false);
  expect(await turn("commit", "edit")).toEqual([1, [[true, 0]]]);
  world.openPr("in review");
  world.pass(200_000);
  expect(await turn("commit", "commit"), "they wait in the copy").toEqual([1, [[false, 2]]]);
  world.openPr("draft");
  world.pass(200_000);
  expect(await turn(), "nothing is left to copy").toEqual([3, []]);
  expect(await turn("edit")).toEqual([3, [[true, 0]]]);
  for (const task of TASKS) world.save(ANTON, ALPHA, { task, branch: "feat/alpha" });
  await world.letRun();
  await world.release(ANTON, ALPHA);
  await world.letRun();
  // Whoever sends next deletes it.
  await takeAndSend(world, other, BETA, false);
  expect([there(), wrongNow(world)]).toEqual([[3, []], []]);
});

test("a PR is closed without a merge: the commits that waited for its review go to the branch", async () => {
  const world = await started(), { origin, computers: [mac] } = world, steps: Step[] = [
    { does: "line", who: ANTON }, { does: "PR", state: "in review" }, { does: "takes", who: ANTON, at: ALPHA, over: false }, { does: "goes on", which: 0 },
    { does: "line", who: ANTON }, { does: "commits one file", who: ANTON }, { does: "goes on", which: 0 }, { does: "all go on" },
    { does: "PR", state: undefined }, { does: "starts again", who: ANTON }, { does: "goes on", which: 0 },
  ];
  for (const each of steps) {
    await play(world, each);
    expect(wrongNow(world)).toEqual([]);
  }
  expect([origin.branches.size, origin.copies.size], "they wait in a copy").toEqual([0, 1]);
  expect(await calmDown(world)).toEqual([]);
  expect([origin.branches.get("feat/alpha"), origin.copies.size]).toEqual([mac.folders.of(ANTON.id).commits, 0]);
  world.openPr("draft");
  expect(origin.pulls.map(({ number, state }) => [number, state])).toEqual([[7, "CLOSED"], [8, "OPEN"]]);
});

// SIM_SEED=31337. The sender copies a restart that came while it waited for origin, and then the folder is lost.
test.each([false, true])("the copy of a folder that is gone stays for a later commit, and not for a restart alone (later commit: %s)", async (isLater) => {
  const world = await started(), { origin, computers: [mac] } = world, { folders } = mac;
  const turn = () => play(world, { does: "ends a turn", who: ANTON }), steps = async (...all: Step[]) => { for (const each of all) await play(world, each); };
  await world.take(ANTON, ALPHA, false);
  folders.commit(ANTON.id, false, "a");
  world.openPr("merged");
  await steps({ does: "work trouble", lost: true }, { does: "all go on" });
  await turn();
  await steps({ does: "goes on", which: 0 }, { does: "starts again", who: ANTON });
  if (isLater) folders.commit(ANTON.id, false, "a");
  const waits = folders.of(ANTON.id).commits.slice(1);
  await world.letRun();
  const copied = () => [...origin.copies.values()].map(({ commits }) => commits);
  expect(copied()).toEqual([waits]);
  folders.remake(ANTON.id);
  await turn();
  await world.letRun();
  expect(copied()).toEqual(isLater ? [waits] : []);
  expect(await calmDown(world)).toEqual([]);
});

test("a merged branch starts again, and what comes after goes to it and into a second PR", async () => {
  const world = await started(), { origin, computers: [mac] } = world, { folders } = mac, mine = () => folders.of(ANTON.id).commits;
  const turn = async (...does: ("commit" | "start again")[]) => {
    world.pass(200_000);
    await mac.look();
    for (const each of does) if (each === "commit") folders.commit(ANTON.id, false); else folders.startAgain(ANTON.id);
    mac.endTurn(ANTON.id);
    await world.letRun();
    return origin.branches.get("feat/alpha")!.length;
  };
  await world.take(ANTON, ALPHA, false);
  expect(await turn("commit")).toBe(1);
  world.openPr("merged");
  expect(await turn("commit"), "it waits").toBe(1);
  world.openPr("draft");
  expect(origin.pulls.map(({ number }) => number), "a second PR would carry nothing that main lacks").toEqual([7]);
  expect(await turn("start again")).toBe(4);
  expect([origin.branches.get("feat/alpha"), origin.copies.size]).toEqual([mine(), 0]);
  world.openPr("draft");
  expect([await turn("start again", "commit"), origin.pulls.map(({ number, state }) => [number, state])]).toEqual([5, [[7, "MERGED"], [8, "OPEN"]]]);
  world.openPr("merged");
  expect(await turn("commit"), "it waits for the second merge").toBe(5);
  expect(await turn("start again")).toBe(8);
  expect(await calmDown(world)).toEqual([]);
});

test("a copy outlives its folder and edits that were thrown away, and goes once its work is committed", async () => {
  const world = await started(), { origin, computers: [mac] } = world, versions = () => [...origin.copies.values()].map(({ edits }) => edits);
  const turn = async () => {
    mac.endTurn(ANTON.id);
    await world.letRun();
    return versions();
  };
  await world.take(ANTON, ALPHA, false);
  mac.folders.edit(ANTON.id, "a");
  mac.folders.edit(ANTON.id, "b");
  const [first] = await turn();
  // The folder is deleted and made again at the same path. Then work goes on in it.
  mac.folders.remake(ANTON.id);
  expect(await turn()).toEqual([first!]);
  mac.folders.edit(ANTON.id, "a");
  const [, second] = await turn();
  expect(versions()).toEqual([first!, { a: expect.any(Number) }]);
  mac.folders.edit(ANTON.id, "b");
  await turn();
  // One of two files is committed and the other one is thrown away.
  mac.folders.commit(ANTON.id, false, "a");
  mac.folders.throwAway(ANTON.id);
  const kept = await turn();
  expect([kept.length, kept[1]!.a, Object.keys(kept[1]!)]).toEqual([2, second!.a!, ["a", "b"]]);
  mac.folders.edit(ANTON.id, "a");
  await turn();
  mac.folders.edit(ANTON.id, "a");
  mac.folders.commit(ANTON.id, false);
  expect(await turn(), "the newer version is in a commit").toEqual(kept);
  expect(await calmDown(world)).toEqual([]);
});

test("a folder that is lost while its work is being sent loses nothing", async () => {
  for (let steps = 0; steps < 6; steps++) {
    const world = await started(), { computers: [mac], jobs } = world;
    await takeAndSend(world, ANTON, ALPHA, false);
    mac.folders.commit(ANTON.id, true);
    mac.folders.edit(ANTON.id);
    mac.endTurn(ANTON.id);
    await world.letRun();
    mac.endTurn(ANTON.id);
    for (let step = 0; step < steps; step++) await jobs.advance(jobs.waiting()[0]?.id ?? "");
    mac.folders.remake(ANTON.id);
    mac.folders.edit(ANTON.id);
    expect(await calmDown(world), `after ${steps} steps`).toEqual([]);
  }
});

test.each(["remake", "remove"] as const)("the copy of a folder that is gone outlives its phase by a month (%s)", async (goes) => {
  const world = await started(), { origin, computers: [mac] } = world, turn = async (who: typeof ANTON | typeof other) => {
    mac.endTurn(who.id);
    await world.letRun();
  };
  await world.take(ANTON, ALPHA, false);
  mac.folders.edit(ANTON.id);
  await turn(ANTON);
  const [copy] = origin.copies.keys();
  for (const task of TASKS) world.save(ANTON, ALPHA, { task, branch: "feat/alpha" });
  await world.release(ANTON, ALPHA);
  mac.folders[goes](ANTON.id);
  await world.letRun();
  // Any work of this person makes the computer look.
  await world.take(other, BETA, false);
  for (const [days, left] of [[0, 1], [29, 1], [2, 0]] as const) {
    world.pass(days * 24 * 60 * 60_000);
    await turn(other);
    expect([...origin.copies.keys()].filter((ref) => ref === copy), `${days} days later`).toHaveLength(left);
  }
});

test("somebody continues a phase: what the other one does from then on stays off their branch and their board, and is copied", async () => {
  const world = await started(), { origin, computers: [mac, tmac] } = world;
  await takeAndSend(world, TARAS, ALPHA, false);
  tmac.folders.edit(TARAS.id);
  tmac.endTurn(TARAS.id);
  await look(world);
  await world.take(ANTON, ALPHA, true);
  mac.folders.commit(ANTON.id, false);
  mac.endTurn(ANTON.id);
  await look(world);
  const [branch] = [[...origin.branches.get("feat/alpha")!]];
  expect(branch).toHaveLength(1);
  tmac.folders.merge(TARAS.id);
  tmac.folders.commit(TARAS.id, false);
  tmac.endTurn(TARAS.id);
  world.save(TARAS, ALPHA, { task: "1", branch: "feat/alpha" });
  await look(world);
  expect([origin.branches.get("feat/alpha"), [...origin.copies.values()].map(({ commits }) => commits.length), origin.markers()]).toEqual([branch, [1], []]);
  expect(notKept(world, tmac).map(({ text }) => text)).toEqual([expect.stringContaining("no longer has phase 1 of alpha, anton does")]);
  expect(wrongNow(world)).toEqual([]);
});

const HOUR = 60 * 60_000;
const holderHere = (world: TwoPeople, who: typeof SESSIONS[number], at: typeof ALPHA | typeof BETA) => valueOf(claimsOf(world.computers[who.on].hub, world.project)).find(({ spec, phase }) => spec === at.spec && phase === at.phase)?.session;

test("with GitHub away for an hour a phase is taken here at once, for everybody here, and origin has it once it is back", async () => {
  const world = await started(), { origin, computers: [mac] } = world;
  mac.line.offline = true;
  await world.take(ANTON, BETA, false);
  await world.take(other, BETA, false);
  expect([holderHere(world, ANTON, BETA), world.told.lastWord(ANTON.id, BETA), world.told.lastWord(other.id, BETA)]).toEqual([ANTON.id, "theirs", "not theirs"]);
  await world.letRun();
  for (let minutes = 0; minutes < 60; minutes += 10) {
    world.pass(HOUR / 6);
    await mac.look();
    await world.letRun();
  }
  expect([holderHere(world, ANTON, BETA), origin.holderOf(BETA)]).toEqual([ANTON.id, undefined]);
  mac.line.offline = false;
  // A look that reads origin before the claim is sent, and stores what it read.
  await mac.look();
  expect(holderHere(world, ANTON, BETA)).toBe(ANTON.id);
  await look(world);
  expect([origin.holderOf(BETA)?.claim.sessionId, holderHere(world, ANTON, BETA)]).toEqual([ANTON.id, ANTON.id]);
  expect(await calmDown(world)).toEqual([]);
});

test("two people take the same phase before either is sent: the first on origin keeps it, and the other hears it and stops", async () => {
  const world = await started(), { origin, computers: [mac, tmac] } = world;
  tmac.line.offline = true;
  await takeAndSend(world, TARAS, BETA, false);
  await takeAndSend(world, ANTON, BETA, false);
  expect([holderHere(world, ANTON, BETA), holderHere(world, TARAS, BETA)]).toEqual([ANTON.id, TARAS.id]);
  world.save(TARAS, BETA, { task: "1", branch: "feat/beta" });
  tmac.line.offline = false;
  await look(world);
  expect([origin.holderOf(BETA)?.claim.sessionId, holderHere(world, TARAS, BETA)]).toEqual([ANTON.id, ANTON.id]);
  expect((await tmac.news(TARAS.id)).join()).toContain("anton took phase 1 of beta");
  expect(notKept(world, tmac).map(({ text }) => text)).toEqual([expect.stringContaining("no longer has phase 1 of beta, anton does")]);
  expect(await mac.news(ANTON.id)).toEqual([]);
  expect(await calmDown(world)).toEqual([]);
});

test("a phase that was given back before origin heard of it is free at once and never gets there", async () => {
  const world = await started(), { origin, computers: [mac] } = world, arrived: string[] = [], was = origin.arrived;
  origin.arrived = (claim) => { arrived.push(claim.claim.sessionId); was(claim); };
  mac.line.offline = true;
  await world.take(ANTON, BETA, false);
  await world.release(ANTON, BETA);
  expect([world.told.lastWord(ANTON.id, BETA), holderHere(world, ANTON, BETA)]).toEqual(["given back", undefined]);
  await world.take(other, BETA, false);
  mac.line.offline = false;
  await look(world);
  expect([arrived, origin.holderOf(BETA)?.claim.sessionId]).toEqual([[other.id], other.id]);
  expect(await calmDown(world)).toEqual([]);
});

test("somebody takes a phase over offline and gives it back: whoever had it on the other computer keeps it", async () => {
  const world = await started(), { origin, computers: [mac] } = world;
  await takeAndSend(world, TARAS, BETA, false);
  await look(world);
  mac.line.offline = true;
  await world.take(ANTON, BETA, true);
  expect(holderHere(world, ANTON, BETA)).toBe(ANTON.id);
  await world.release(ANTON, BETA);
  expect(holderHere(world, ANTON, BETA)).toBe(TARAS.id);
  expect(await calmDown(world)).toEqual([]);
  expect(origin.holderOf(BETA)?.claim.sessionId).toBe(TARAS.id);
});

test.each([true, false])("a late push of a claim that was given back brings nobody back (somebody took it over: %s)", async (isTakenOver) => {
  const world = await started(), { origin, jobs } = world, goOn = () => jobs.advance(jobs.waiting()[0]?.id ?? "");
  origin.trouble.claims = "late";
  await world.take(ANTON, BETA, false);
  await goOn();
  const last = isTakenOver ? other : ANTON;
  if (isTakenOver) await world.take(other, BETA, true);
  await world.release(last, BETA);
  for (let turn = 0; turn < 4; turn++) await goOn();
  origin.arrive();
  world.pass(3 * 60_000);
  await world.letRun();
  expect(origin.holderOf(BETA)).toBeUndefined();
  expect(await calmDown(world)).toEqual([]);
});

test.each(["before", "after"] as const)("a session takes back a phase whose delete got no answer: the delete arrives %s its new claim, and nobody else gets in", async (arrives) => {
  const world = await started(), { origin, jobs } = world;
  await takeAndSend(world, other, BETA, false);
  await world.close(other, BETA);
  origin.trouble.claims = "late";
  while (origin.trouble.claims) await jobs.advance(jobs.waiting()[0]!.id);
  await world.take(other, BETA, false);
  if (arrives === "after") await world.letRun();
  origin.arrive();
  expect([world.told.lastWord(other.id, BETA), wrongNow(world)]).toEqual(["theirs", []]);
  await world.letRun();
  await look(world);
  await world.take(TARAS, BETA, false);
  expect([world.told.lastWord(TARAS.id, BETA), origin.holderOf(BETA)?.claim.sessionId]).toEqual(["not theirs", other.id]);
  expect(await calmDown(world)).toEqual([]);
});

test("a release that ends while it takes a claim back leaves the session its phase, also when the delete arrives after that", async () => {
  const world = await started(), { origin } = world, was = origin.arrived;
  await world.take(ANTON, ALPHA, false);
  origin.release("sealed");
  origin.arrived = (claim) => {
    [origin.arrived, origin.trouble.claims] = [was, "late"];
    was(claim);
  };
  while (origin.arrived !== was) await world.jobs.advance(world.jobs.waiting()[0]!.id);
  origin.release(undefined);
  await world.letRun();
  origin.arrive();
  expect([world.told.lastWord(ANTON.id, ALPHA), origin.holderOf(ALPHA)?.claim.sessionId, wrongNow(world)]).toEqual(["theirs", ANTON.id, []]);
  expect(await calmDown(world)).toEqual([]);
});

test("whoever gives back a phase that was taken over here reads who has it, before origin knows", async () => {
  const world = await started();
  await takeAndSend(world, other, BETA, false);
  await world.take(ANTON, BETA, true);
  await world.release(other, BETA);
  expect([holderHere(world, other, BETA), world.origin.holderOf(BETA)?.claim.sessionId, wrongNow(world)]).toEqual([ANTON.id, other.id, []]);
  expect(await calmDown(world)).toEqual([]);
});

test("a release that was asked for before the claim arrived takes it back, and the session reads why", async () => {
  const world = await started(), { origin, computers: [mac] } = world;
  await world.take(ANTON, ALPHA, false);
  origin.release("sealed");
  await world.letRun();
  expect([origin.holderOf(ALPHA), holderHere(world, ANTON, ALPHA)]).toEqual([undefined, undefined]);
  expect((await mac.news(ANTON.id)).join()).toMatch(/^\S+ \S+ Your claim on phase 1 of alpha was taken back: it waits for PR #7.*Stop and hand off\. [^\n]*$/);
  expect(await calmDown(world)).toEqual([]);
});

const leftOn = (world: TwoPeople) => world.computers.map((computer) => ({ ...world.hereOf(computer), ...computer.line, person: computer.person }));

// The trouble is over. What was saved leaves without another command, unless the process that sends was lost: then the next
// look starts one. Only what the release holds stays, and after it nothing does.
async function calmDown(world: TwoPeople): Promise<string[]> {
  const { origin, computers } = world;
  origin.trouble.board = origin.trouble.claims = origin.trouble.work = undefined;
  origin.arrive();
  for (const { line } of computers) line.offline = line.losesSender = false;
  await world.letRun();
  const problems = leftOn(world).filter(({ isLeft, needsLook }) => isLeft && !needsLook).map(({ person }) => `${person} still has something to send`);
  await look(world);
  await look(world);
  problems.push(...leftOn(world).flatMap(({ unsent }) => unsent).filter(({ args }) => !origin.isHeld() || (args as { spec: string }).spec !== "alpha").map(({ command, problem }) => `a ${command} waits for nothing: ${problem}`));
  if (origin.isHeld()) origin.release(undefined);
  // GitHub is asked again after two minutes.
  world.pass(200_000);
  await look(world);
  problems.push(...computers.flatMap(({ folders, hub }) => notSent(origin, folders, hub, world.project)));
  // Whoever is on a merged branch places the phase again. Then nothing holds its commits back.
  for (const { id, on } of SESSIONS) {
    computers[on].folders.startAgain(id);
    computers[on].endTurn(id);
  }
  await world.letRun();
  await look(world);
  return [...problems, ...leftOn(world).flatMap(({ unsent }) => unsent.map(({ command, problem }) => `a ${command} never leaves: ${problem}`)), ...wrongAtTheEnd(world),
    ...computers.flatMap(({ folders, hub }) => [...workLeft(origin, folders, hub, world.project), ...vanished(origin, folders)])];
}
