import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { startCoordinator } from "../commands/crew/background-ticks";
import { isCoordinated, keepsTurn, leavesTurn, takeTurn } from "../crew/coordinator-turn";
import type { Lease } from "../hub/lease";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { FIX } from "./lane-world";
import { hubFolder, valueOf } from "./hub-fixture";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const turnOf = (f: CrewInHub, version = "2.0.0") => valueOf(takeTurn(f.crews.hub, version, f.now()));

test("one coordinator has the turn, a newer plugin takes it, and it is kept only while no crew is left behind", async () => {
  const f = crew = await crewInHub();
  const { hub } = f.crews;
  const old = turnOf(f)!;
  expect(turnOf(f)).toBeUndefined();
  expect(turnOf(f, "1.9.0")).toBeUndefined();
  const newer = turnOf(f, "2.0.1")!;
  expect(keepsTurn(hub, old, f.now())).toBe(false);
  // A computer that slept finds its turn again as long as nobody took it.
  expect(isCoordinated(hub, f.now() + 60_000)).toBe(false);
  expect(keepsTurn(hub, newer, f.now() + 60_000)).toBe(true);
  expect(leavesTurn(hub, newer)).toBe(false);
  f.change({ state: "paused" });
  expect(leavesTurn(hub, newer)).toBe(true);
  expect(keepsTurn(hub, newer, f.now())).toBe(false);
  expect(turnOf(f, "1.9.0")).toBeDefined();
});

test("a process is started for the first crew at work and not for the next", async () => {
  const f = crew = await crewInHub();
  const started: string[][] = [];
  const start = () => startCoordinator(f.crews.hub, f.now(), (args) => started.push(args));
  f.change({ state: "paused" });
  start();
  expect(started).toBeEmpty();
  f.change({ state: "running" });
  start();
  start();
  expect(started).toMatchObject([["--coordinate", expect.stringContaining('"epoch":1')]]);
});

test("without its overseer a crew starts its first phase, and the next one when that worker is done", async () => {
  const f = crew = await crewInHub({ spec: "alpha", needs: ["1"] });
  await f.coordinate(turnOf(f)!, async (n) => {
    await f.pass();
    if (n === 1) {
      Object.assign(f.git, { head: FIX, own: 1, merged: true });
      f.state.done = ["1"];
      f.die();
    }
    if (n === 2) f.change({ state: "paused" });
    return "looked";
  });
  expect(f.workers().map(({ target, state }) => [target, state])).toEqual([["1", "ended"], ["2", "started"]]);
  expect(isCoordinated(f.crews.hub, f.now())).toBe(false);
});

test("a crew whose ticks fail calls its overseer, with a rest between them", async () => {
  const f = crew = await crewInHub();
  const at: number[] = [];
  await f.coordinate(turnOf(f)!, async (n) => {
    at.push(f.clock.now());
    if (n === 2) expect(f.heard()).toBeUndefined();
    if (n === 3) f.change({ state: "paused" });
    return "failed";
  });
  expect(f.heard()?.news).toBe(true);
  expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(60_000);
});

test("the process takes over the turn it was given and ends without a crew", async () => {
  using home = hubFolder();
  const hub = home.open();
  const turn: Lease = valueOf(takeTurn(hub, "2.0.0", Date.now()))!;
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "../commands/crew/coordinator-main.ts"), "--coordinate", JSON.stringify(turn)], { env: { ...process.env, SPEC_HUB: home.root }, stderr: "pipe" });
  expect([await child.exited, await new Response(child.stderr).text()]).toEqual([0, ""]);
  expect(isCoordinated(hub, Date.now())).toBe(false);
});
