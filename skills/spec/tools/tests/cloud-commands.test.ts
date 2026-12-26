import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { showCrew } from "../commands/crew/show-crew";
import { giveUpWorker } from "../commands/crew/give-up-worker";
import { saveNote } from "../crew/overseer/instruction-store";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";
import { bookkeeping } from "../hub/change";
import { cloudHost } from "../runtime/claude/cloud-host";
import { storeCloudTips } from "../sync/cloud-tips";
import { putClaim } from "./claims-in-hub";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { claim } from "./factories";
import { OWN } from "./crew-tick-fast";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";

// What the overseer types about a worker in Claude's cloud, and what its ticks say.

const CLOUD = "cloud-1a2b3c4d", BRANCH = "cloud/alpha-1-1a2b3c4d";
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

// It pushed nothing but its first commits: `log` is what Git prints of them, and the newest one is home already.
async function inCloud(cloud: Partial<CloudRun> = {}, log = "\x1ec1\x1fStart\x1f\x1fSpec-Session: cse_01Claude") {
  const f = crew = await crewInHub(), told: string[] = [], { run: git } = f.deps.runner, { hub, project } = f.crews, origin = { tip: "c1", log };
  f.deps.hosts["claude-cloud"] = cloudHost({ terminal: async () => { throw Error("nobody is started here"); }, async run(argv) { told.push(argv[2] ?? ""); return { code: 0, stdout: "Sent to cloud session.", stderr: "" }; } });
  f.deps.runner.run = (argv, options) => {
    if (argv[1] === "ls-remote" && argv.at(-1) === `refs/heads/${BRANCH}`) return { code: 0, stdout: `${origin.tip}\trefs/heads/${BRANCH}`, stderr: "" };
    if (argv[1] === "cat-file") return { code: 0, stdout: "", stderr: "" };
    const range = argv.at(-2);
    if (argv[1] !== "log" || !range?.startsWith("c0..")) return git(argv, options);
    const entries = origin.log.split("\x1e"), end = entries.findIndex(entry => entry.startsWith(range.slice(4) + "\x1f"));
    return { code: 0, stdout: entries.slice(0, end + 1).join("\x1e"), stderr: "" };
  };
  const record = fakeRecord();
  seedRecord(record, joinedDocs("alpha", ["1", "2"].map((id) => phaseDoc({ id, pr: "A", tasks: [1, 2].map((n) => task({ id: `${id}.${n}` })) }))));
  Object.assign(record, { fetchedAt: new Date(f.now()), tracking: record.tip });
  Object.assign(f.deps, { seams: { startSender: () => {}, recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const worker: Worker = { id: "1a2b3c4d-0000-4000-8000-000000000000", project, run: f.runs()[0]!.id, host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, sentAt: f.now(),
    state: "started", session: CLOUD, cwd: f.lane, branch: "feat/alpha-pr-a", cloud: { branch: BRANCH, session: "session_01Claude", base: "c0", carried: "c1", ...cloud } };
  f.add({ workers: [worker] });
  putClaim(hub, project, claim({ spec: "alpha", phase: "1", sessionId: CLOUD, workspace: f.lane }));
  const round = () => {
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", "t", f.now(), 1000))!;
    valueOf(storeCloudTips(hub, project, [{ branch: BRANCH, tip: origin.tip }], f.now(), lease));
    valueOf(bookkeeping.giveBackLease(hub, lease));
    valueOf(bookkeeping.markRead(hub, project, { main: f.now() }));
  };
  round();
  const onPhase = () => f.workers().filter(({ target }) => target === "1");
  return { ...f, told, origin, round, onPhase, row: () => f.workers().find(({ id }) => id === worker.id)!, giveUp: () => giveUpWorker(f.root, ["execute", "alpha", "1"], f.crews, f.deps) };
}

test("stop it: it gets five minutes, the wait ends when they are over, and nobody starts the phase until the user says so", async () => {
  const f = await inCloud();
  await f.tick("--no-launch");
  expect(await f.giveUp()).toBe("crew give-up: Stopping alpha 1. It has five minutes for a last push. Nobody starts it again until the user says so: crew launch execute alpha 1");
  expect(f.told).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*Stop now\./)]);
  expect(await f.message(CLOUD)).toBe("crew message: alpha execute 1 was told to stop, and nobody writes to it any more");
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  const began = f.clock.now();
  expect(await f.wait()).toBe("alpha execute 1 had its five minutes");
  expect(f.clock.now() - began).toBeLessThan(6 * 60_000);
  f.later(6);
  expect(await f.tick()).toContain("Stopped: alpha 1 · 0 of 2 tasks done. What it pushed is kept, and anything it pushes later stays on its own branch. To go on: crew launch execute alpha 1.");
  // The next phase of its lane starts, and this one doesn't.
  await f.tick();
  expect(f.workers().map(({ target, state }) => [target, state])).toEqual([["1", "ended"], ["2", "started"]]);
  f.die();
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0002 · alpha execute 1");
});

test("stop it in a crew that nobody directs: what it pushed is home, and it is closed at once", async () => {
  const f = await inCloud();
  f.change({ state: "paused", overseer: undefined });
  expect(await f.giveUp()).toStartWith("crew give-up: Stopped: alpha 1. What it pushed is kept");
  expect([f.row().state, f.row().closing?.stoodDown, f.crews.store.read().claims, f.told]).toEqual(["ended", true, [], []]);
});

test("bring it back: it goes on here after its five minutes, and the next worker reads the note", async () => {
  const f = await inCloud();
  expect(await f.launch("execute", "alpha", "1", "--note", "Mind the old template")).toBe("Bringing alpha 1 back. It has five minutes for a last push, then it goes on here once a slot is free.");
  expect(f.onPhase()).toHaveLength(1);
  f.later(6);
  expect(await f.tick()).toContain("Back from the cloud: alpha 1, and it goes on here (0 of 2 tasks done).");
  expect(f.onPhase().map(({ state, cloud }) => [state, cloud !== undefined])).toEqual([["ended", true], ["started", false]]);
  expect(f.brief()).toContain("Mind the old template");
});

test("move it: refused while the project can't, and the worker here goes on", async () => {
  const f = crew = await crewInHub();
  await f.tick();
  expect(await f.launch("execute", "alpha", "1", "--cloud")).toMatch(/^crew launch: alpha 1 can't move to the cloud: this project has no cloud setup yet \(.*\)\. It goes on here$/);
  expect(f.workers()).toMatchObject([{ state: "started" }]);
  expect(f.workers()[0]?.moveToCloud).toBeUndefined();
});

test("move it, and its worker here finishes the phase first: nobody says anything about the cloud", async () => {
  const f = crew = await crewInHub();
  await f.tick();
  valueOf(f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => ({ ...worker, moveToCloud: { notes: [] } })) } })));
  Object.assign(f.state, { done: ["1"] });
  f.die();
  for (const said of [await f.tick(), await f.tick()]) expect(said).not.toMatch(/cloud|alpha 1 held/);
});

test("quiet for 45 minutes: one nudge, which the overseer reads, and 30 minutes later it goes on here", async () => {
  const f = await inCloud();
  f.later(46);
  f.round();
  await f.pass();
  expect(f.told).toEqual([expect.stringContaining("Nothing came from you for 45 minutes")]);
  // The background tick found it, and the overseer reads it once.
  expect(f.heard()?.news).toBeTrue();
  expect(await f.tick()).toContain("alpha execute 1 · nothing was pushed for 45 minutes, so it was asked whether it is still there.");
  expect(await f.tick()).not.toContain("whether it is still there");
  f.later(31);
  f.round();
  await f.pass();
  expect(f.heard()?.news).toBeTrue();
  expect(await f.tick()).toContain("alpha 1 went quiet in the cloud, so it goes on here (0 of 2 tasks done).");
  expect(f.onPhase().map(({ state }) => state)).toEqual(["ended", "started"]);
});

test("its machine never came up: told to begin after 15 minutes, closed after 15 more, and the phase goes on here", async () => {
  const f = await inCloud({}, "");
  f.origin.tip = "c0";
  const { carried: _, ...cloud } = f.row().cloud!;
  valueOf(f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => worker.cloud ? { ...worker, cloud, madeAt: f.now() } : worker) } })));
  f.later(1);
  f.round();
  expect(await showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps)).toMatch(/not at work yet · .*nothing pushed since it was started/);
  f.later(15);
  f.round();
  expect(await f.tick()).toContain("alpha execute 1 · nothing was pushed since it was started, so it was told to begin.");
  expect(f.told).toEqual([expect.stringContaining("Begin now with your first message")]);
  f.later(16);
  f.round();
  expect(await f.tick()).toContain("alpha 1 never began in the cloud, so it goes on here (0 of 2 tasks done).");
  expect(f.onPhase().map(({ state }) => state)).toEqual(["ended", "started"]);
});

test("a message waits while the answer to its question may be lost", async () => {
  const asked = { sha: "c1", on: { crew: 1 }, answerNumber: 1 };
  const f = await inCloud({ lastNumber: 1, boundaries: { 1: "c1" }, question: asked });
  expect(await f.message(CLOUD)).toStartWith("crew message: not sent. The answer to its question got lost");
  f.origin.log += "\x1ec2\x1fBad\x1f\x1fSpec-Ack: 9";
  f.origin.tip = "c2";
  f.round();
  expect(await f.message(CLOUD)).toContain("answer to its question got lost");
  expect(f.told).toEqual([]);
  f.origin.log += "\x1ec3\x1fOk\x1f\x1fSpec-Ack: 1";
  f.origin.tip = "c3";
  f.round();
  expect(await f.message(CLOUD)).toStartWith("Sent to cloud-1a2b3c4d as message 2.");
});

test("after hours without a look the overseer's tick begins with one summary, and only once", async () => {
  const f = await inCloud({}, "\x1ec1\x1fAsk\x1fWhich one?\nRecommended: the first\x1fSpec-Session: cse_01\x1fSpec-State: parked");
  await f.tick("--no-launch");
  expect(await f.tick("--no-launch")).not.toContain("Nobody looked");
  f.later(7 * 60);
  f.round();
  await f.pass();
  const said = await f.tick("--no-launch");
  expect(said).toStartWith(`Nobody looked for 7 hours. In the cloud since then:\n  alpha 1 · asks: "Which one? Recommended: the first" · 0 of 2 tasks done\nTell the user all of it in one message.`);
  expect(await f.tick("--no-launch")).not.toContain("Nobody looked");
});

const noted = (f: Awaited<ReturnType<typeof inCloud>>, words: string) => valueOf(saveNote(f.crews.hub, OWN, f.runs()[0]!.id, { keep: [{ kind: "instruction", words, meaning: words, forWorkers: true, replaces: [], saidIn: [words] }], end: [], marks: [] }, f.now()));

test("a worker there gets the words of an instruction, and has them once it confirmed the message", async () => {
  const f = await inCloud();
  noted(f, "No weekends");
  await f.tick("--no-launch");
  expect(f.told).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*\(i1 is new\)(.|\n)*"No weekends"/)]);
  await f.tick("--no-launch");
  expect([f.told.length, f.row().knownInstructions]).toEqual([1, undefined]);
  Object.assign(f.origin, { tip: "c2", log: `${f.origin.log}\x1ec2\x1fOk\x1f\x1fSpec-Ack: 1` });
  f.round();
  await f.tick("--no-launch");
  expect([f.told.length, f.row().knownInstructions]).toEqual([1, ["i1"]]);
});

test("an instruction never hides an answer that got lost", async () => {
  const f = await inCloud({ lastNumber: 3, question: { sha: "c1", on: { crew: 1 }, answerNumber: 3 } });
  noted(f, "No weekends");
  expect(await f.tick("--no-launch")).toContain("alpha execute 1 still follows the older instructions: not sent. The answer to its question got lost");
  expect(f.told.filter((text) => text.includes("No weekends"))).toEqual([]);
});
