import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import * as fc from "fast-check";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "../../hub/open";
import { hubFolder } from "../hub-fixture";
import { withSettings } from "../tree";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { PHASES, SPECS, TASKS, type Trouble } from "./shared-origin";
import { SESSIONS, twoPeople, type TwoPeople } from "./two-people";
import { notSent, workLeft } from "./folders";
import { notKept, wrongAtTheEnd, wrongNow } from "./two-people-checks";

const who = fc.constantFrom(...SESSIONS), at = fc.record({ spec: fc.constantFrom(...SPECS), phase: fc.constantFrom(...PHASES) });
const trouble = fc.constantFrom<Trouble>("lost", "late", "dies");
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ does: fc.constant("ticks" as const), who, at, task: fc.constantFrom(...TASKS), lane: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("adds" as const), who, at }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("takes" as const), who, at, over: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("releases" as const), who, at }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("looks" as const), who }) },
  { weight: 14, arbitrary: fc.record({ does: fc.constant("goes on" as const), which: fc.nat(5) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("all go on" as const) }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("time" as const), ms: fc.constantFrom(5_000, 60_000, 300_000) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("board trouble" as const), trouble }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constant("claim trouble" as const), trouble }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("late pushes arrive" as const) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("line" as const), who }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constantFrom("forgets the board" as const, "rewrites the branch" as const), who }) },
  { weight: 6, arbitrary: fc.record({ does: fc.constantFrom("edits" as const, "commits" as const, "commits" as const, "ends a turn" as const, "ends a turn" as const, "ends a turn" as const, "merges" as const, "commits a key" as const), who }) },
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
    case "looks": return void await world.computers[step.who.on].look();
    case "goes on": return world.jobs.advance(world.jobs.waiting()[step.which % Math.max(1, world.jobs.waiting().length)]?.id ?? "");
    case "all go on": return world.letRun();
    case "time": return world.pass(step.ms);
    case "board trouble": return void (world.origin.trouble.board = step.trouble);
    case "claim trouble": return void (world.origin.trouble.claims = step.trouble);
    case "late pushes arrive": return world.origin.arrive();
    case "line": { const { line } = world.computers[step.who.on]; return void (line.offline = !line.offline); }
    case "forgets the board": return world.computers[step.who.on].forgetBoard();
    case "rewrites the branch": return world.rewriteBranch(step.who);
    case "edits": return world.computers[step.who.on].folders.edit(step.who.id);
    case "commits": case "commits a key": return world.computers[step.who.on].folders.commit(step.who.id, step.does === "commits a key");
    case "merges": return world.computers[step.who.on].folders.merge(step.who.id);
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

const [ANTON, , TARAS] = SESSIONS, ALPHA = { spec: "alpha", phase: "1" } as const, BETA = { spec: "beta", phase: "1" } as const;

test("while a release holds the branch, a tick on it holds only what touches its phase, and its session can hand off", async () => {
  const world = await started();
  await world.take(ANTON, ALPHA, false);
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
  await world.take(ANTON, BETA, false);
  world.save(ANTON, BETA, { task: "1", branch: "feat/beta" });
  await world.release(ANTON, BETA);
  expect(world.origin.holderOf(BETA), "its tick has still to go").toBeDefined();
  await world.letRun();
  expect([world.origin.holderOf(BETA), world.origin.markers().length, wrongNow(world)]).toEqual([undefined, 1, []]);
});

test("a command that dies right after it claimed a phase leaves it to the next look, which keeps it", async () => {
  const world = await started();
  world.origin.trouble.claims = "dies";
  await world.take(ANTON, ALPHA, false);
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
  const world = await started(), { origin, computers: [mac] } = world, there = () => [origin.branches.get("feat/alpha")?.length ?? 0, [...origin.copies.values()].map(({ edits, commits }) => [edits > 0, commits.length])];
  const turn = async (...does: ("edit" | "commit")[]) => {
    for (const each of does) mac.folders[each](ANTON.id, false);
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
  expect([there(), wrongNow(world)]).toEqual([[3, []], []]);
});

test("somebody continues a phase: what the other one does from then on stays off their branch and their board, and is copied", async () => {
  const world = await started(), { origin, computers: [mac, tmac] } = world;
  await world.take(TARAS, ALPHA, false);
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

const leftOn = (world: TwoPeople) => world.computers.map((computer) => ({ ...world.hereOf(computer), ...computer.line, person: computer.person }));

// The trouble is over. What was saved leaves without another command, unless the process that sends was lost: then the next
// look starts one. Only what the release holds stays, and after it nothing does.
async function calmDown(world: TwoPeople): Promise<string[]> {
  const { origin, computers } = world;
  origin.trouble.board = origin.trouble.claims = origin.trouble.work = undefined;
  origin.arrive();
  for (const { line } of computers) line.offline = false;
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
  for (const { id, on } of SESSIONS) computers[on].endTurn(id);
  await world.letRun();
  await look(world);
  return [...problems, ...leftOn(world).flatMap(({ unsent }) => unsent.map(({ command, problem }) => `a ${command} never leaves: ${problem}`)), ...wrongAtTheEnd(world),
    ...computers.flatMap(({ folders, hub }) => workLeft(origin, folders, hub, world.project))];
}
