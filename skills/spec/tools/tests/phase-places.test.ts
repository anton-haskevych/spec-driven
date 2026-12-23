import { afterEach, expect, test } from "bun:test";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchCommand } from "../commands/launch";
import { tabsInHub } from "../commands/crew/phase-places";
import type { PlaceFn } from "../launch/place-for-launch";
import { claim } from "./factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { stubRunner } from "./stub-runner";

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

const openTab = (f: CrewInHub, phase = "1", place: PlaceFn = async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha-pr-a", path: f.lane } })) =>
  launchCommand(f.root, ["execute", "alpha", phase], { env: {}, runner: stubRunner([]), place, tabs: tabsInHub(f.crews, f.root, f.deps) });

test("a tab has its slot before its folder is made, and whoever opens there keeps the promise", async () => {
  const f = await newCrew();
  const text = await openTab(f, "1", async () => {
    expect(f.workers()).toMatchObject([{ state: "starting", slot: 1, target: "1" }]);
    return { ok: true, value: { kind: "found", branch: "feat/alpha-pr-a", path: f.lane } };
  });
  expect(text).toContain("run this in a new terminal: cd");
  expect(await f.session("other").enter("2")).toBe(`the worker on phase 1 of alpha is in ${f.lane}`);
  // The app may name the session as it likes.
  expect(await f.session("named-by-orca").enter("1")).toBe("in");
  expect(f.workers()).toMatchObject([{ state: "started", session: "named-by-orca", slot: 1, cwd: f.lane, launch: { home: f.deps.claudeHome } }]);
  expect(await openTab(f)).toBe(`launch: phase 1 of alpha has a worker already: session named-by-orca in ${f.lane} still running`);
});

test("a tab that never opened, or that nobody used, holds nobody up", async () => {
  const f = await newCrew();
  expect(await openTab(f, "1", async () => { throw Error("setup interrupted"); })).toContain("setup interrupted");
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
  await openTab(f);
  const [, tab] = f.workers();
  f.later(9);
  // It was closed again, so the person asks once more.
  expect(await openTab(f)).toContain("run this");
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }, { id: tab!.id, state: "starting", madeAt: f.now() }]);
  f.later(11);
  await f.session("other").enter("2");
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }, { id: tab!.id, state: "withdrawn" }, { session: "other", state: "started" }]);
});

test("a tab opens for a phase whose session ended with its claim, not for one that is still claimed", async () => {
  const f = await newCrew();
  const held = f.session("holder", "/elsewhere");
  mkdirSync(join(f.common, "spec-board/claims"), { recursive: true });
  writeFileSync(join(f.common, "spec-board/claims/alpha#1.json"), JSON.stringify(claim({ spec: "alpha", phase: "1", sessionId: "holder", workspace: "/elsewhere" })));
  expect(await openTab(f)).toBe("launch: phase 1 of alpha is claimed by session holder in /elsewhere");
  held.close();
  expect(await openTab(f)).toContain("run this");
});
