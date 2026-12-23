import { afterEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COORDINATOR } from "../crew/coordinator-turn";
import { bookkeeping } from "../hub/change";
import { remember, notesOf } from "../crew/run-notes";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { viewOf } from "./fake-record";
import { OWN } from "./crew-tick-fast";
import { valueOf } from "./hub-fixture";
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
