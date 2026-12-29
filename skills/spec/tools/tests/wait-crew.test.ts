import { afterEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { askForCrew } from "../commands/crew/crew-questions";
import { COORDINATOR } from "../crew/coordinator-turn";
import { bookkeeping } from "../hub/change";
import type { Worker } from "../crew/rules/crews";
import { remember, notesOf } from "../crew/run-notes";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { HOLD_LABEL, toPrRows } from "../pr/checks/rollup";
import { heldClaim } from "./factories";
import { viewOf } from "./fake-record";
import { OWN } from "./crew-tick-fast";
import { valueOf } from "./hub-fixture";
import { FIX } from "./lane-world";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { sharedOrigin } from "./wait-deps";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
async function ticked(options?: Parameters<typeof crewInHub>[0]) {
  const f = crew = await crewInHub(options);
  expect(await f.tick()).toContain("1 launched");
  return f;
}
const FULL = "dead0001-1234-4567-8912-123456789abc";

test("a wait is quiet about what the tick started and saw, and ends within seconds when a worker needs somebody", async () => {
  const f = await ticked();
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  const worker = f.session(FULL);
  await worker.enter("1");
  worker.claimed("1");
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  const [, running] = f.processes;
  Object.assign(running!, { waitingFor: "permission" });
  expect(await f.wait()).toBe("dead0001 alpha execute 1 · waits for permission");
  // Only a tick says that the overseer heard it.
  expect(await f.wait()).toContain("permission");
  await f.tick();
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  Object.assign(running!, { waitingFor: "approval" });
  expect(await f.wait()).toContain("approval");
  f.processes.length = 1;
  const began = f.clock.now();
  expect(await f.wait()).toStartWith("dead0001 alpha execute 1 · not running");
  expect(f.clock.now() - began).toBeLessThanOrEqual(5_000);
});

test("a worker's note, somebody else's look and a crew that changed hands end a wait", async () => {
  const f = await ticked();
  mkdirSync(join(f.lane, "docs/specs/alpha/in-flight"), { recursive: true });
  writeFileSync(join(f.lane, "docs/specs/alpha/CLAUDE.md"), "# Alpha");
  writeFileSync(join(f.lane, "docs/specs/alpha/progress.md"), "- [ ] Phase 1 — Work → `phases/phase-1.md`");
  await f.tick();
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  writeFileSync(join(f.lane, "docs/specs/alpha/in-flight/phase-1.md"), "Ready for the next worker");
  expect(await f.wait()).toContain("phase-1.md changed");
  await f.tick();
  const [worker] = f.workers();
  valueOf(f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((each) => ({ ...each, state: "ended" as const, leftAt: f.now() })) } })));
  expect(await f.wait()).toBe(`${worker!.title} worker cleared`);
  f.change({ overseer: "another" });
  expect(await f.wait()).toStartWith("crew wait: you direct no crew on alpha");
});

test("a worker the overseer started after its tick is no news, that it left is", async () => {
  const f = crew = await crewInHub();
  await f.tick("--no-launch");
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched");
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  f.processes.length = 1;
  f.later();
  expect(await f.wait()).toContain("not running");
});

test("a crew without a free slot, or with a start nobody answered, looks again when that can help", async () => {
  const f = crew = await crewInHub();
  f.state.lost = true;
  await f.tick();
  const began = f.clock.now();
  expect(await f.wait()).toBe("A start without an answer can be settled now");
  expect(f.clock.now() - began).toBeGreaterThan(100_000);
  // The next tick starts nothing, and still nobody knows.
  f.later(-10);
  await f.tick("--no-launch");
  expect(f.workers()).toMatchObject([{ state: "uncertain" }]);
  expect(await f.wait()).toBe("A start without an answer can be settled now");
});

test("a crew that waits for a slot looks again as soon as another crew's worker leaves one", async () => {
  const f = crew = await crewInHub();
  mkdirSync(join(f.common, "spec-board"));
  f.add({ workers: [1, 2, 3, 4, 5, 6].map((slot): Worker => ({ id: "x" + slot, project: "elsewhere", host: "claude", kind: "execute", spec: "other", target: String(slot), title: "other execute " + slot, madeAt: 0, state: "started", slot, session: "session" + slot })) });
  f.processes.push(...[1, 2, 3, 4, 5, 6].map((slot) => ({ sessionId: "session" + slot, state: "live" as const, name: "other execute " + slot })));
  expect(await f.tick()).toContain("waits for a slot");
  expect(await f.wait("--timeout", "1m")).toBe("heartbeat");
  valueOf(f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((each) => each.slot === 3 ? { ...each, state: "ended", leftAt: f.now() } : each) } })));
  expect(await f.wait()).toBe("A slot is free again");
});

test("while the coordinator looks after the crew only its findings end a wait, and without it the wait looks itself", async () => {
  const f = await ticked();
  f.processes.length = 1;
  const turn = valueOf(bookkeeping.takeLease(f.crews.hub, COORDINATOR, "c", f.now(), 60_000));
  expect(turn).toBeDefined();
  expect(await f.wait("--timeout", "50s")).toBe("heartbeat");
  const { told } = valueOf(notesOf(f.crews.hub, f.runs()[0]!.id));
  valueOf(remember(f.crews.hub, OWN, f.runs()[0]!.id, { told: JSON.stringify({ ...JSON.parse(told!), news: true }) }));
  expect(await f.wait()).toBe("Something waits for you. Run crew tick");
  valueOf(remember(f.crews.hub, OWN, f.runs()[0]!.id, { told: told! }));
  // The coordinator leaves a paused crew alone.
  f.change({ state: "paused" });
  expect(await f.wait()).toBe("crew changed");
  f.change({ state: "running" });
  expect(await f.wait()).toContain("not running");
});

test("a crew that stands still ends its overseer's wait once, and again when the next worker has ended", async () => {
  const f = await ticked();
  const lookedAfter = () => valueOf(bookkeeping.takeLease(f.crews.hub, COORDINATOR, "c", f.now(), 60_000));
  const ask = (text: string, phase: string) => askForCrew(["--spec", "alpha", text, "--about", "alpha", "--phase", phase], f.crews, f.deps);
  ask("Skipped until Anton says go", "2");
  await f.tick();
  Object.assign(f.git, { head: FIX, own: 1, merged: true });
  f.state.done = ["1"];
  f.die();
  await f.pass();
  // Another look before the overseer heard it takes nothing back.
  await f.pass();
  lookedAfter();
  const said = await f.wait();
  for (const part of ["Nobody is at work", "Skipped until Anton says go", "alpha 2", "crew release --spec alpha", "Run crew tick"]) expect(said).toContain(part);
  expect(await f.tick()).toContain("Skipped until Anton says go");
  // What the overseer does itself is no news to it.
  ask("Which color?", "1");
  await f.tick("--no-launch");
  await f.pass();
  lookedAfter();
  expect(await f.wait("--timeout", "20s")).toBe("heartbeat");
  // No tick follows a launch of its own.
  expect(await f.launch("babysit", "alpha", "A")).toContain("Launched");
  f.die();
  await f.pass();
  lookedAfter();
  expect(await f.wait()).toContain("Nobody is at work");
});

test("an answer on the remote ends a wait, and a claim of this crew's own worker doesn't", async () => {
  const f = await ticked();
  using shared = sharedOrigin(f.now);
  const question = questionDoc({ about: "alpha#1" });
  const docs = (answered: boolean) => ({ ...joinedDocs("alpha", [phaseDoc({ tasks: [task()] })]),
    [questionDocPath("alpha", "q1")]: answered ? { ...question, answer: { by: "me", at: "now", text: "go" } } : question });
  f.extra.plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs(false)) });
  await f.tick();
  shared.write(docs(false));
  f.waiting.upkeep = shared.upkeep(f.clock);
  shared.origin.take("anton", "alpha", "1", FULL);
  await f.session(FULL).enter("1");
  shared.after(50_000, () => shared.write(docs(true)));
  expect(await f.wait()).toContain("alpha q1");
  expect(f.clock.now()).toBeGreaterThanOrEqual(50_000);
});

const PR = { number: 41, headRefName: "feat/alpha", headRefOid: "head", labels: [{ name: HOLD_LABEL }], reviewDecision: "CHANGES_REQUESTED" };
const review = (id: string) => ({ ...PR, state: "OPEN", latestReviews: [{ id, state: "CHANGES_REQUESTED" }] });

// The board that both the ticks and the waits of a crew read.
function sharedBoard(f: CrewInHub) {
  const shared = sharedOrigin(f.now), docs = joinedDocs("alpha", [phaseDoc({ tasks: [task()] })]);
  shared.write(docs);
  f.extra.plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
  return shared;
}

// A crew whose last tick saw a held PR, and an origin that still has it.
async function heldPr() {
  const f = await ticked();
  const shared = sharedBoard(f);
  const see = (id: string) => { f.extra.prs = toPrRows([review(id)], [], []); return f.tick(); };
  const github = (id: string, state: "OPEN" | "MERGED" = "OPEN") => shared.origin.pulls.set(41, { ...toPrRows([], [{ ...review(id), state }], [])[0]!, repository: "o/r" });
  await see("first");
  github("first");
  f.waiting.upkeep = shared.upkeep(f.clock);
  return { ...f, shared, see, github, [Symbol.dispose]: () => shared[Symbol.dispose]() };
}

test("a second review of the same held commit ends a wait once somebody looked, and so does its merge", async () => {
  using f = await heldPr();
  f.shared.after(20_000, () => f.github("second"));
  expect(await f.wait()).toBe("PR #41 review changed");
  expect(f.clock.now()).toBeGreaterThanOrEqual(20_000);
  // GitHub out of reach is no change.
  f.extra.prFailure = "review offline";
  await f.see("first");
  delete f.extra.prFailure;
  await f.see("second");
  expect(await f.wait("--timeout", "70s")).toBe("heartbeat");
  f.github("second", "MERGED");
  expect(await f.wait()).toBe("PR #41 review changed");
});

test("a held PR that the last tick didn't know yet ends the wait once, and then its review does", async () => {
  using f = await heldPr();
  f.extra.prs = [];
  await f.tick();
  expect(await f.wait()).toBe("PR #41 waits for a review");
  await f.see("first");
  expect(await f.wait("--timeout", "70s")).toBe("heartbeat");
  f.github("second");
  expect(await f.wait()).toBe("PR #41 review changed");
});

test("an hour without the remote ends no wait, and what happened meanwhile does once it is back", async () => {
  using f = await heldPr();
  const HOUR = 3_600_000, { origin, calls } = f.shared;
  origin.offline = true;
  while (f.clock.now() < HOUR) expect(await f.wait()).toMatch(/^heartbeat · the remote could not be read since \d\d:\d\d \(origin unreachable\)$/);
  expect(calls.remote).toBeLessThanOrEqual(60 + 5);
  origin.offline = false;
  f.github("first", "MERGED");
  const back = f.clock.now();
  expect(await f.wait()).toBe("PR #41 review changed");
  expect(f.clock.now() - back).toBeLessThanOrEqual(95_000);
});

test("somebody elsewhere who gives a phase back while a tick decides ends the next wait", async () => {
  const f = await ticked();
  using shared = sharedBoard(f);
  const { sha } = shared.origin.take("peer", "alpha", "2")!;
  const peer = heldClaim("remote", { spec: "alpha", phase: "2", workspace: "/peer" });
  Object.assign(f.extra, { claims: [peer], knownClaims: [{ project: "", spec: "alpha", phase: "2", session: "peer", person: "peer", machine: "peer-mac", cwd: "/peer", takenAt: "", sha }] });
  await f.tick();
  f.waiting.upkeep = shared.upkeep(f.clock);
  expect(await f.wait("--timeout", "20s")).toBe("heartbeat");
  shared.origin.free("alpha", "2");
  expect(await f.wait()).toBe("alpha 2 remote ownership cleared");
});

test("one overseer waits once at a time", async () => {
  const f = await ticked();
  const first = f.wait("--timeout", "1m");
  expect(await f.wait()).toBe("crew wait: already waiting for this overseer");
  expect(await first).toBe("heartbeat");
});

test("a review on a different spec leaves the crew waiting for its own PR", async () => {
  using f = await heldPr();
  const other = { ...review("elsewhere"), number: 42, headRefName: "feat/beta" };
  f.shared.after(10_000, () => f.shared.origin.pulls.set(42, { ...toPrRows([], [other], [])[0]!, repository: "o/r" }));
  f.shared.after(40_000, () => f.github("second"));
  expect(await f.wait()).toBe("PR #41 review changed");
  expect(f.clock.now()).toBeGreaterThanOrEqual(40_000);
});
