import { afterEach, expect, test } from "bun:test";
import { claim } from "./factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";

// `claim take` and `claim release` in the hub, beside the claim itself.

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const newCrew = async (options?: Parameters<typeof crewInHub>[0]) => crew = await crewInHub(options);
const FULL = "dead0001-1234-4567-8912-123456789abc";

test("a crew's worker enters its own row, and its handoff leaves the row to the crew", async () => {
  const f = await newCrew();
  await f.tick();
  const worker = f.session(FULL), stranger = f.session("stranger", "/trees/other");
  expect(await stranger.enter("1")).toBe(`phase 1 of alpha has a worker already: session dead0001 in ${f.lane} still running`);
  expect(await worker.enter("1")).toBe("in");
  worker.claimed("1");
  expect(f.workers()).toMatchObject([{ state: "started", session: FULL, enteredAt: f.now(), claimedAt: f.now(), slot: 1 }]);
  expect(await worker.leave("1")).toBeTrue();
  expect(f.workers()).toMatchObject([{ state: "started", slot: 1 }]);
});

test("a person's session has one phase in a folder, and gives slot and folder back at once", async () => {
  const f = await newCrew();
  const mine = f.session("mine"), next = f.session("next");
  expect(await mine.enter("1")).toBe("in");
  mine.claimed("1");
  // Another Claude folder knows nothing of this session, so its row says where to ask.
  expect(f.workers()).toMatchObject([{ state: "started", session: "mine", cwd: f.lane, slot: 1, launch: { home: f.deps.claudeHome } }]);
  expect(await mine.enter("1")).toBe("in");
  expect(await mine.enter("2")).toBe(`the worker on phase 1 of alpha is in ${f.lane}`);
  expect(await next.enter("2")).toBe(`the worker on phase 1 of alpha is in ${f.lane}`);
  expect(await mine.leave("1")).toBeTrue();
  expect(await mine.leave("1")).toBeTrue();
  expect(await next.enter("2")).toBe("in");
  expect(f.workers()).toMatchObject([{ state: "released", target: "1" }, { state: "started", session: "next", slot: 1 }]);
});

test("a session that ended is in nobody's way, although no crew has looked since", async () => {
  const f = await newCrew();
  const gone = f.session("gone"), next = f.session("next");
  await gone.enter("1");
  gone.claimed("1");
  gone.close();
  f.later();
  const held = claim({ spec: "alpha", phase: "1", sessionId: "gone", workspace: f.lane });
  expect((await next.judge([held])).get("gone")).toMatchObject({ kind: "ended" });
  expect(await next.enter("1")).toBe("in");
  expect(f.workers()).toMatchObject([{ session: "gone", state: "ended" }, { session: "next", state: "started", slot: 1 }]);
});

test("a babysitter has a place only when a crew sent it", async () => {
  const f = await newCrew();
  expect(await f.session("mine").enter("pr-A")).toBe("in");
  expect(f.workers()).toEqual([]);
  f.add({ workers: [{ id: "sitter", project: f.crews.project, run: f.runs()[0]!.id, host: "claude", kind: "babysit", spec: "alpha", target: "A", title: "alpha babysit A", madeAt: 1, state: "started", session: "dead0001", cwd: f.lane }] });
  const sitter = f.session(FULL);
  expect(await sitter.enter("pr-A")).toBe("in");
  sitter.claimed("pr-A");
  expect(f.workers()).toMatchObject([{ id: "sitter", session: FULL, claimedAt: f.now() }]);
});
