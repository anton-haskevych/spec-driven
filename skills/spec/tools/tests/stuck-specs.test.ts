import { afterEach, expect, test } from "bun:test";
import { change } from "../hub/change";
import { openHub, type Hub } from "../hub/open";
import { projectHere } from "../workspaces/clone-hub";
import { gitAt } from "../core/git";
import { withUpkeepNotice } from "../plan/upkeep-notice";
import { mayStartSettle, noteJudged, seenNow } from "../sync/judged-projects";
import type { SettleEnding } from "../sync/settle-ending";
import { hearStuck } from "../sync/stuck-specs";
import { DAILY, SOON, type Stop } from "../sync/stuck-specs-rules";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { gitStub } from "./stub-runner";
import { hubFolder, valueOf } from "./hub-fixture";

const START = new Date(2027, 0, 4, 12, 0).getTime(), SLOW: Stop = { why: "too slow", raw: "timed out after 20000 ms" }, REFUSED: Stop = { why: "refused", raw: "x is not on the board" };
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

function settled(hub: Hub, project: string, began: number, stuck: Record<string, Stop>, more: Partial<SettleEnding> = {}) {
  const seen = valueOf(seenNow(hub, project));
  valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: noteJudged(db, project, { readAt: began, began }, seen, { end: "failed", again: DAILY, stuck: new Map(Object.entries(stuck)), withheld: new Set(), ...more }) })));
}

test("each reason is told once until the spec could be judged, also when somebody hears it while a settle runs", () => {
  using folder = hubFolder();
  const hub = folder.open(), hear = (at: number) => hearStuck(hub, "p", at).length;
  settled(hub, "p", START, { x: SLOW });
  settled(hub, "p", START + SOON, { x: SLOW });
  expect(hear(START + SOON)).toBe(1);
  settled(hub, "p", START + 3 * SOON, { x: REFUSED });
  expect(hear(START + 3 * SOON)).toBe(1);
  settled(hub, "p", START + 6 * SOON, { x: SLOW });
  expect(hear(START + 6 * SOON), "told before").toBe(0);
  settled(hub, "p", START + 7 * SOON, {});
  settled(hub, "p", START + 8 * SOON, { x: SLOW });
  settled(hub, "p", START + 9 * SOON, { x: SLOW });
  expect(hear(START + 9 * SOON), "another time").toBe(1);
});

test("several specs with one reason are one line", () => {
  using folder = hubFolder();
  const hub = folder.open(), stuck = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g"].map((spec) => [spec, SLOW]));
  for (const at of [START, START + SOON]) settled(hub, "p", at, { ...stuck, x: REFUSED });
  expect(hearStuck(hub, "p", START + SOON)).toEqual([
    "Couldn't check whether a, b, c, d, e and 2 more shipped: Git took too long. Trying again at 12:10. Nothing for you to do.",
    "Couldn't check whether x shipped: the board refused the change. Trying again at 12:10. Nothing for you to do.",
  ]);
});

test("a stuck spec starts the next settle at its own time, and one that left the board starts none", () => {
  using folder = hubFolder();
  const hub = folder.open(), starts = (at: number) => mayStartSettle(hub, "p", START, at);
  settled(hub, "p", START, { x: SLOW });
  expect([starts(START + SOON - 1), starts(START + SOON)]).toEqual([false, true]);
  // It had to wait once more though its time had come.
  settled(hub, "p", START + 2 * SOON, {}, { end: "time was up", withheld: new Set(["x"]) });
  expect(starts(START + 2 * SOON)).toBeFalse();
  settled(hub, "p", START + 3 * SOON, {}, { end: "finished" });
  expect(starts(START + 3 * SOON + DAILY - 1)).toBeFalse();
});

test("a background tick leaves the line for the overseer, who has nothing to do for it", async () => {
  const f = crew = await crewInHub(), { hub, project } = f.crews;
  await f.pass();
  await f.tick();
  const before = /\d+ for you/.exec(await f.tick())![0], now = f.deps.now().getTime();
  for (const at of [now - 6 * SOON, now]) settled(hub, project, at, { x: SLOW });
  await f.pass();
  const said = await f.tick();
  expect(said).toContain("Couldn't check whether x shipped: Git took too long.");
  expect(said).toContain(before);
  expect(await f.tick()).not.toContain("Couldn't check");
});

test("whoever looks at the board hears it, and not while the board can't be read", () => {
  const hub = valueOf(openHub()), runner = gitStub({ commonDir: "/repo/.git" }), project = projectHere(gitAt("/repo", runner))!.project;
  const look = () => withUpkeepNotice("board", "/repo", { runner, env: {}, now: new Date(START + SOON) });
  const isAway = (problem: string | null) => valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: void db.run("INSERT INTO synced (project, problem) VALUES (?1, ?2) ON CONFLICT (project) DO UPDATE SET problem = ?2", [project, problem]) })));
  for (const at of [START, START + SOON]) settled(hub, project, at, { x: SLOW });
  isAway("unreachable");
  expect(look()).toBe("board");
  isAway(null);
  expect(look()).toStartWith("board\nCouldn't check whether x shipped");
  expect(look()).toBe("board");
  valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: void ["synced", "judged_projects"].map((table) => db.run(`DELETE FROM ${table} WHERE project = ?`, [project])) })));
  hub.close();
});
