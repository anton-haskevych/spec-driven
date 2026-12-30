import { linkedProcedure } from "./instructions";
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { roomInCloud } from "../commands/crew/cloud-filling";
import { renewLimit } from "../commands/crew/known-limit";
import { closedWork } from "../crew/closed-work";
import { doubtAboutCloud } from "../crew/rules/cloud-arrivals";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";
import { bookkeeping } from "../hub/change";
import { storeCloudTips } from "../sync/cloud-tips";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { valueOf } from "./hub-fixture";

// A crew that fills the cloud by itself, when the machines there don't come up or nobody knows the week's limit.

const MINUTE = 60_000, NOW = 600 * MINUTE;
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

const there = (target: string, madeAt: number, cloud: Partial<CloudRun>, more: Partial<Worker> = {}): Worker =>
  ({ id: `w${target}`, project: "p", host: "claude", kind: "execute", spec: "alpha", target, title: `alpha execute ${target}`, madeAt: madeAt * MINUTE, sentAt: madeAt * MINUTE, state: "started", cloud: { branch: `cloud/${target}`, base: "b", ...cloud }, ...more });
const silent = { leaves: { by: 0, why: "silent" as const } };
const dead = (target: string, madeAt: number, leftAt: number) => there(target, madeAt, silent, { state: "ended", leftAt: leftAt * MINUTE });

test("after one that never arrived nobody goes for an hour, then one at a time, until one that was started later arrives", () => {
  const room = (...rows: Worker[]) => doubtAboutCloud(rows, NOW, ({ target }) => target === "9")?.room;
  const lately = dead("1", 550, 580), before = dead("1", 480, 530);
  expect([room(), room(there("2", 590, {})), room(lately), room(before)]).toEqual([undefined, undefined, 0, 1]);
  // One from before that still works says nothing about new machines. One that came after it does.
  expect([room(there("2", 100, { carried: "c" }), lately), room(lately, there("2", 551, { carried: "c" }))]).toEqual([0, undefined]);
  // Its crew has not brought its push home yet, but this computer saw it.
  expect([room(lately, there("9", 551, {})), room(there("9", 100, {}), lately)]).toEqual([undefined, 0]);
  // Somebody is tried already. One that nobody ever closed holds nothing up.
  expect([room(before, there("2", 590, {})), room(before, there("2", 531, {}))]).toEqual([0, 1]);
  // Claude refused the start itself. One that a person stopped, and one that went quiet later, say nothing about machines.
  expect(room(there("1", 590, {}, { state: "withdrawn", leftAt: 590 * MINUTE }))).toBe(0);
  expect([{ leaves: { by: 0, why: "stopped" as const } }, { ...silent, carried: "c" }].map((cloud) => room(there("1", 550, cloud, { state: "ended", leftAt: 580 * MINUTE })))).toEqual([undefined, undefined]);
});

test("a Claude move uses the common cap but leaves a Codex recovery probe free", async () => {
  const f = crew = await crewInHub();
  const cloudRefill = { host: "codex", home: f.root, limit: 2 } as const;
  const run = { ...f.runs()[0]!, project: "p", cloudRefill };
  const deps = { ...f.deps, now: () => new Date(NOW) };
  const failed = there("1", 480, { profile: { home: f.root } }, { host: "codex", state: "withdrawn", leftAt: 530 * MINUTE });
  const other = { host: "claude", home: f.lane } as const;
  expect(roomInCloud([failed], run, deps, f.crews.hub, [other]).free).toBe(1);
  expect(roomInCloud([failed], run, deps, f.crews.hub, [cloudRefill]).free).toBe(0);
  const recent = { ...failed, leftAt: 590 * MINUTE };
  expect(roomInCloud([recent, there("2", 595, { carried: "ok" })], run, deps, f.crews.hub).free).toBe(0);
  expect(roomInCloud([recent], { ...run, cloudRefill: { ...other, limit: 2 } }, deps, f.crews.hub).free).toBe(2);
});

test("refill capacity counts every cloud but only its own account can enter or clear cooldown", async () => {
  const f = crew = await crewInHub(), run = { ...f.runs()[0]!, project: "p", cloudWorkers: 2 };
  const busy = { ...there("1", 500, {}), run: run.id, host: "codex" as const };
  const room = (...rows: Worker[]) => roomInCloud([busy, ...rows], run, { ...f.deps, now: () => new Date(NOW) }, f.crews.hub);
  const failed = dead("2", 550, 580), arrived = there("3", 590, { carried: "ok" });
  for (const foreign of [{ host: "codex" as const }, { launch: { home: "/other" } }]) {
    expect(room({ ...failed, ...foreign })).toEqual({ free: 1 });
    expect(room(failed, { ...arrived, ...foreign }).free).toBe(0);
  }
});

test("a push that this computer saw opens the cloud again, before its own crew brings it home", async () => {
  const f = crew = await crewInHub(), { hub, project } = f.crews, run = { ...f.runs()[0]!, cloudWorkers: 2 };
  const rows = [dead("1", 550, 580), there("2", 590, {})].map((row) => ({ ...row, project }));
  const free = () => roomInCloud(rows, run, { ...f.deps, now: () => new Date(NOW) }, hub).free;
  const round = (tip: string) => {
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", "test", NOW, 1000))!;
    valueOf(storeCloudTips(hub, project, [{ branch: "cloud/2", tip }], NOW, lease));
    valueOf(bookkeeping.giveBackLease(hub, lease));
  };
  expect(free()).toBe(0);
  // The commit its branch was cut from is no push.
  round("b");
  expect(free()).toBe(0);
  round("c1");
  expect(free()).toBe(2);
});

test("a machine that never came up is no failed try of its phase", () => {
  const ended = (cloud: Partial<CloudRun>) => ["a", "b"].map((id) => ({ ...there("1", 1, { ...silent, ...cloud }, { state: "ended" as const, leftAt: 2, closing: { ownCommits: 0 } }), id }));
  const isStopped = (rows: Worker[]) => closedWork({ ok: true, value: rows }, []).stopped({ spec: "alpha", phase: "1" });
  expect([isStopped(ended({})), isStopped(ended({ carried: "c" }))]).toEqual([false, true]);
});

test("the overseer reads who never began, always in the same words, and the wait ends with the hour", async () => {
  const f = crew = await crewInHub(), now = f.now(), row = { ...dead("9", 0, 0), project: f.crews.project, run: f.runs()[0]!.id, madeAt: now - 30 * MINUTE, leftAt: now };
  f.deps.asyncRunner = { run: async () => ({ code: 1, stdout: "", stderr: "not here" }) };
  f.change({ cloudWorkers: 2, workers: 0 });
  f.add({ workers: [{ ...row, cloud: { ...row.cloud!, session: "session_01X", swept: true } }] });
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  const line = (said: string) => said.split("\n").filter((each) => each.includes("never began in the cloud (")).join();
  const said = line(await f.tick());
  expect(said).toStartWith("alpha 9 never began in the cloud (https://claude.ai/code/session_01X), so its machine may not come up. Nothing else goes there by itself for an hour");
  const route = /What to look at: (.+\.md) §8/.exec(said)?.[1];
  if (!route) throw Error(said);
  const cloud = linkedProcedure(readFileSync(join(import.meta.dir, "../..", route), "utf8"), /^## 8\. /m);
  expect(cloud).toMatch(/never began in the cloud .*open that session.*Which environment/);
  expect(cloud).toContain("defaultEnvironmentId");
  f.later(20);
  expect(line(await f.tick())).toBe(said);
  expect(await f.wait("--timeout", "10m")).toBe("heartbeat");
  expect(await f.wait("--timeout", "40m")).toBe("New workers can go to the cloud again");
});

test("an unknown or old limit is asked for once, and what comes back counts at once", async () => {
  const f = crew = await crewInHub(), home = f.deps.claudeHome = join(f.root, "claude"), asked: (readonly string[])[] = [];
  mkdirSync(home, { recursive: true });
  const uses = (utilization: number, ago: number) => f.tree.write("claude/.claude.json", JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: f.now() - ago * MINUTE, utilization: { seven_day: { utilization } } } }));
  const started = f.deps.asyncRunner;
  f.deps.asyncRunner = { async run(argv, options) { if (argv[1] !== "-p") return started.run(argv, options); asked.push([...argv, options?.env?.CLAUDE_CONFIG_DIR ?? "none"]); uses(95, 0); return { code: 0, stdout: "", stderr: "" }; } };
  f.change({ cloudWorkers: 2 });
  uses(50, 59);
  await renewLimit(f.crews.hub, f.deps);
  expect(asked).toEqual([]);
  uses(50, 61);
  // Its real tick asks before it chooses.
  expect(await f.tick()).toContain("90% or more of the weekly Claude limit is used");
  expect(asked).toEqual([["claude", "-p", "/usage", "--no-session-persistence", "--safe-mode", home]]);
  uses(50, 61);
  await renewLimit(f.crews.hub, f.deps);
  expect(asked).toHaveLength(1);
  // Nobody answered: the crew goes on, as its workers here do.
  expect(roomInCloud(f.workers(), f.runs()[0]!, f.deps, f.crews.hub)).toEqual({ free: 2 });
});

test("the only requested move consumes no Claude refresh even with spare standing capacity", async () => {
  const f = crew = await crewInHub({ spec: "alpha", needs: ["1"] });
  f.change({ cloudWorkers: 2 });
  const run = f.runs()[0]!, refreshes: string[] = [];
  f.deps.hosts["claude-cloud"] = { ...f.deps.hosts["claude-cloud"], usage: {
    ...f.deps.hosts["claude-cloud"].usage, refresh: async () => { refreshes.push("Claude"); },
  } };
  f.add({ workers: [{ id: "source", project: run.project, run: run.id, host: "claude", kind: "execute", spec: "alpha",
    target: "1", title: "alpha execute 1", madeAt: 1, leftAt: 2, cwd: f.lane, state: "ended", closing: {},
    moveToCloud: { destination: { host: "codex", home: f.root }, notes: [] } }] });
  await f.tick();
  expect(refreshes).toEqual([]);
  expect(f.workers().at(-1)?.host).toBe("codex");
});
