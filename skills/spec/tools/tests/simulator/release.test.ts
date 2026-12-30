import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { releaseContents, type ReleasePhase } from "../../crew/rules/release-contents";
import { mayPush, mayStart, type ReleaseReading } from "../../crew/rules/release-hold";
import { releaseStep } from "../../crew/rules/release-step";
import type { ReleaseRequest } from "../../plan/docs/release-doc";
import { releaseRequest, sealedRelease } from "../record-factories";
import { processes, type Luck, type Process } from "./processes";
import { holdsInEveryOrder, sameOrdersEveryTime } from "./random-orders";

// Sessions that take phases, and one release of what is finished, each on a computer of its own. Origin is all they share,
// and everybody can stop between any two of its answers.
const PHASES = ["1", "2", "3"];

interface Worker { id: string; phase: string; goesOn: boolean; at: number }

function shared() {
  const jobs = processes();
  const claims = new Map<string, string>();
  const phases: ReleasePhase[] = PHASES.map((id) => ({ id, tasks: [], commits: [], done: false, shipped: false, onBranch: "none" }));
  const workers: Worker[] = [];
  const wrong: string[] = [];
  let release: ReleaseRequest | undefined;
  let branch = "crew/one", moves = 0, pr: "none" | "open" | "merged" = "none";

  const read = (luck: Luck): ReleaseReading => luck === "good" ? release : "unread";

  const work = (phase: string) => jobs.start(phase, async (self) => {
    await self.outside("push the claim");
    if (claims.has(phase) || phases.find(({ id }) => id === phase)!.done) return;
    claims.set(phase, self.id);
    if (mayStart(read(await self.outside("read the release")), { phase, integrating: true, claim: "new", who: "other" }) !== "yes") {
      await self.outside("take the claim back");
      claims.delete(phase);
      return;
    }
    const worker = { id: self.id, phase, goesOn: true, at: ++moves };
    workers.push(worker);
    await handOver(self, worker);
  });

  // The push, then the claim. The other way round nobody would wait for the push.
  async function handOver(self: Process, worker: Worker) {
    const target = branch;
    let may = mayPush(read(await self.outside("read the release before the push")), { branch: target, who: "other" });
    while (typeof may === "object" && may.unread) may = mayPush(read(await self.outside("read the release again")), { branch: target, who: "other" });
    if (may === "yes") {
      await self.outside("push the branch");
      if (release?.sealed?.branch === target) wrong.push(`phase ${worker.phase} moved the sealed branch`);
      Object.assign(phases.find(({ id }) => id === worker.phase)!, { done: true, onBranch: "all", commits: [`${worker.phase}${++moves}`] });
    }
    await self.outside("give the claim back");
    worker.goesOn = false;
    claims.delete(worker.phase);
  }

  // One tick of whoever carries the release.
  const carry = () => jobs.start("release", async (self) => {
    await self.outside("read the board");
    if (!release) return;
    const from = release;
    const contents = releaseContents({
      phases, unexplained: [], dropped: [], attributed: new Set(), writers: [...claims].map(([phase, session]) => ({ phase, session })),
      changes: phases.filter(({ done, shipped }) => done && !shipped).map(({ id, commits }) => ({ commit: commits[0] ?? "", paths: ["a"], owner: { phase: id } })),
    });
    const step = releaseStep({ release, contents, tip: "head", pushes: [], attributed: [], unsent: false, sitter: false, stuck: new Map(),
      pr: pr === "none" ? { kind: "none" } : { kind: "read", number: 7, state: pr, head: "head", held: true, holdsSeal: true } });
    await self.outside(`do: ${step.kind}`);
    // Saved over what was read. Somebody else's change makes it try again on the next tick.
    if (release !== from) return;
    if (step.kind === "finish") release = { ...from, finish: step.phases };
    if (step.kind === "seal") release = { ...from, sealed: sealedRelease({ branch, head: "head", phases: contents.kind === "eligible" ? contents.phases : [] }) };
    if (step.kind === "launch") pr = "open";
    if (step.kind === "save-number") release = { ...from, pr: step.number };
    if (step.kind === "end") release = undefined;
    if (step.kind === "continue") {
      for (const { id } of from.sealed?.phases ?? []) phases.find((phase) => phase.id === id)!.shipped = true;
      release = undefined;
      branch = `crew/after-${moves}`;
      pr = "none";
    }
  });

  return {
    jobs, work, carry, workers, claims,
    ask() { release ??= releaseRequest({ finish: [], pr: undefined }); },
    merge() { if (pr === "open") pr = "merged"; },
    release: () => release,
    problems: () => [...wrong, ...(release?.sealed ? workers.filter(({ goesOn }) => goesOn).map(({ phase }) => `phase ${phase} goes on although the release is sealed`) : [])],
  };
}

type Step = { what: "work"; phase: string } | { what: "carry" | "ask" | "merge" } | { what: "go on"; which: number; luck: Luck };
const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ what: fc.constant("work" as const), phase: fc.constantFrom(...PHASES) }) },
  { weight: 5, arbitrary: fc.record({ what: fc.constantFrom("carry" as const, "carry" as const, "carry" as const, "ask" as const, "merge" as const) }) },
  { weight: 12, arbitrary: fc.record({ what: fc.constant("go on" as const), which: fc.nat(9), luck: fc.constantFrom<Luck>("good", "good", "good", "refused") }) },
);

test("a release and a session that mayStart would refuse never both go on, and nobody moves a sealed branch", async () => {
  let sealed = 0, continued = 0;
  await holdsInEveryOrder(fc.array(step, { maxLength: 80, size: "max" }), async (steps) => {
    const world = shared();
    for (const each of steps) {
      const before = world.release();
      if (each.what === "work") await world.work(each.phase);
      else if (each.what === "carry") await world.carry();
      else if (each.what === "go on") await world.jobs.advance(world.jobs.waiting()[each.which % Math.max(1, world.jobs.waiting().length)]?.id ?? "", each.luck);
      else world[each.what]();
      expect(world.problems()).toEqual([]);
      if (!before?.sealed && world.release()?.sealed) sealed++;
      if (before?.sealed && !world.release()) continued++;
    }
  }, 400);
  if (sameOrdersEveryTime) expect(Math.min(sealed, continued), "releases are sealed and carried to their end").toBeGreaterThan(5);
});

async function oneFinished() {
  const world = shared();
  await world.jobs.finish((await world.work("1")).id);
  return { ...world, carryOn: async () => world.jobs.finish((await world.carry()).id) };
}

test("the claim is first: the release waits for its handoff", async () => {
  const world = await oneFinished();
  const worker = await world.work("2");
  await world.jobs.advance(worker.id);
  await world.jobs.advance(worker.id);
  world.ask();
  await world.carryOn();
  expect(world.release()?.sealed).toBeUndefined();
  expect(world.workers.at(-1)).toMatchObject({ phase: "2", goesOn: true });
  await world.jobs.finish(worker.id);
  await world.carryOn();
  expect(world.release()?.sealed?.phases.map(({ id }) => id)).toEqual(["1", "2"]);
});

test("the release is first: the claim is taken back", async () => {
  const world = await oneFinished();
  const worker = await world.work("2");
  world.ask();
  await world.jobs.advance(worker.id);
  // The claim is there and its session hasn't read the release yet. The release sees it and waits.
  await world.carryOn();
  expect(world.release()?.sealed).toBeUndefined();
  await world.jobs.finish(worker.id);
  expect(world.claims.size).toBe(0);
  await world.carryOn();
  expect(world.release()?.sealed?.phases.map(({ id }) => id)).toEqual(["1"]);
});

test("a claim between the recorded merge and the next branch is refused, and goes on afterwards", async () => {
  const world = await oneFinished();
  world.ask();
  await world.carryOn();
  await world.carryOn();
  await world.carryOn();
  world.merge();
  const continuing = await world.carry();
  await world.jobs.advance(continuing.id);
  await world.jobs.finish((await world.work("2")).id);
  expect(world.workers.map(({ phase }) => phase)).toEqual(["1"]);
  await world.jobs.finish(continuing.id);
  expect(world.release()).toBeUndefined();
  await world.jobs.finish((await world.work("2")).id);
  expect(world.workers.map(({ phase }) => phase)).toEqual(["1", "2"]);
});
