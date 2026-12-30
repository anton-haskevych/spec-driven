import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { showCrew } from "../commands/crew/show-crew";
import { saveNote } from "../crew/overseer/instruction-store";
import { ask, answer, questionsOf, NOBODY_ASKS } from "../crew/run-notes";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { CLOUD, inCloud as setup } from "./cloud-in-hub";
import { OWN } from "./crew-tick-fast";
import { bookkeeping } from "../hub/change";
import { valueOf } from "./hub-fixture";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

const inCloud = async (...args: Parameters<typeof setup>) => crew = await setup(...args);

test("settling a different crew's overdue stop closes only the original crew's question", async () => {
  const f = await inCloud({ question: { sha: "c1", on: { crew: 1 } }, leaves: { by: 0, why: "stopped" } });
  const { hub } = f.crews, active = f.runs()[0]!, owner = { ...active, id: "old", spec: "beta" };
  f.add({ runs: [owner] });
  for (const run of [active, owner]) expect(valueOf(ask(hub, OWN, run.id, { text: run.id }, f.now()))).toBe(1);
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w => ({ ...w, run: owner.id })),
    runs: all.runs.map(run => run.id === owner.id ? { ...run, overseer: undefined } : run) } })));
  await f.tick("--no-launch");
  expect(f.row().state).toBe("ended");
  expect([owner, active].map(run => valueOf(questionsOf(hub, run.id))[0]?.answer)).toEqual([NOBODY_ASKS, undefined]);
});

async function answered() {
  const f = await inCloud({ question: { sha: "c1", on: { crew: 1 } } });
  const run = f.row().run!, { hub } = f.crews;
  valueOf(ask(hub, OWN, run, { text: "Which?", spec: "alpha", phase: "1" }, f.now()));
  valueOf(answer(hub, OWN, run, 1, "Keep both", f.now()));
  f.replies.push("Session is busy");
  return f;
}

test("busy yields to the next worker, wakes without a push and ignores a premature confirmation", async () => {
  const f = await answered();
  const other = { ...f.row(), target: "2", title: "other", id: "other", session: "cloud-11111111", cwd: f.root,
    cloud: { branch: "other", leaves: { why: "stopped" as const, by: 0 } } };
  f.add({ workers: [other] });
  await f.tick("--no-launch");
  expect(f.told).toHaveLength(1);
  expect(f.workers().find(w => w.id === "other")?.state).toBe("ended");
  expect(f.row().cloud?.question?.answerNumber).toBe(1);
  expect(f.row().message).toBeUndefined();
  expect(f.heard()?.retry).toBeTrue();
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  expect(await f.wait("--timeout", "3m")).toContain("settled now");
  expect(await f.message(CLOUD)).toContain("not sent");
  f.origin.log += "\x1ec2\x1fBad\x1f\x1fSpec-Ack: 1";
  f.origin.tip = "c2";
  f.round();
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w => w.session === CLOUD ? { ...w, cloud: { ...w.cloud!, carried: "c2" } } : w) } })));
  await f.pass();
  expect(f.told).toEqual([expect.stringContaining("Keep both"), f.told[0]!]);
  expect(f.row().message).toMatchObject({ number: 1, boundary: "c2", resume: true });
  f.origin.log += "\x1ec3\x1fOk\x1f\x1fSpec-Ack: 1";
  f.origin.tip = "c3";
  f.round();
  await f.tick("--no-launch");
  expect(f.row().message?.number).not.toBe(1);
  expect(f.told.filter(text => text.includes("Keep both"))).toHaveLength(2);
});

test("a busy stop keeps its deadline and its acknowledgment cannot erase an earlier answer", async () => {
  const f = await answered();
  await f.tick("--no-launch");
  f.replies.push("Session is busy");
  expect(await f.giveUp()).toContain("busy");
  const deadline = f.row().cloud?.leaves?.by;
  f.later(1);
  await f.giveUp();
  expect(f.row().cloud?.leaves?.by).toBe(deadline);
  expect(f.told.map(text => text.split("\n")[0])).toEqual(["Message 1", "Message 2", "Message 2"]);
  f.origin.log += "\x1ec2\x1fStop\x1f\x1fSpec-Ack: 2";
  f.origin.tip = "c2";
  f.round();
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w => ({ ...w, cloud: { ...w.cloud!, carried: "c2" } })) } })));
  f.later(5);
  expect(await f.tick("--no-launch")).toContain("remote stop unconfirmed");
  expect(f.row().cloud?.lastWords?.text).toContain("Keep both");
});

test("a paused crew cannot wake the worker to answer, and a running crew can", async () => {
  const f = await answered();
  f.replies.length = 0;
  f.change({ state: "paused" });
  await f.tick("--no-launch");
  expect(f.told).toEqual([]);
  f.change({ state: "running" });
  await f.tick("--no-launch");
  expect(f.row().message).toMatchObject({ number: 1, resume: true });
});

test("stop it: it gets five minutes, the wait ends when they are over, and nobody starts the phase until the user says so", async () => {
  const f = await inCloud();
  await f.tick("--no-launch");
  expect(await f.giveUp()).toBe("crew give-up: Stop requested for alpha 1 · remote stop unconfirmed. It has five minutes for a last push. Nobody starts it again until the user says so: crew launch execute alpha 1");
  expect(f.told).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*Stop now\./)]);
  expect(await f.message(CLOUD)).toBe("crew message: alpha execute 1 has a stop request, so nobody writes to it any more");
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  const began = f.clock.now();
  expect(await f.wait()).toBe("alpha execute 1 had its five minutes");
  expect(f.clock.now() - began).toBeLessThan(6 * 60_000);
  f.later(6);
  expect(await f.tick()).toContain("Stopped tracking alpha 1 · remote stop unconfirmed · 0 of 2 tasks done. What it pushed is kept, and anything it pushes later stays on its own branch. To go on: crew launch execute alpha 1.");
  // The next phase of its lane starts, and this one doesn't.
  await f.tick();
  expect(f.workers().map(({ target, state }) => [target, state])).toEqual([["1", "ended"], ["2", "started"]]);
  f.die();
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0002 · alpha execute 1");
});

test("stop it in a crew that nobody directs: what it pushed is home, and it is closed at once", async () => {
  const f = await inCloud();
  f.change({ state: "paused", overseer: undefined });
  expect(await f.giveUp()).toStartWith("crew give-up: Stopped tracking alpha 1 · remote stop unconfirmed. What it pushed is kept");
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
  expect(said).toStartWith(`Nobody looked for 7 hours. In the cloud since then:\n  alpha 1 · Claude Code (cloud) · asks: "Which one? Recommended: the first" · 0 of 2 tasks done\nTell the user all of it in one message.`);
  expect(await f.tick("--no-launch")).not.toContain("Nobody looked");
});

const noted = (f: Awaited<ReturnType<typeof inCloud>>, words: string) => valueOf(saveNote(f.crews.hub, OWN, f.runs()[0]!.id, { keep: [{ kind: "instruction", words, meaning: words, forWorkers: true, replaces: [], saidIn: [words] }], end: [], marks: [] }, f.now()));

test("busy instructions wait for another tick without manual delivery", async () => {
  const f = await inCloud();
  noted(f, "No weekends");
  f.replies.push("Session is busy");
  expect(await f.tick("--no-launch")).not.toContain("SendMessage");
  expect(f.heard()?.retry).toBeTrue();
  await f.pass();
  expect(f.told).toHaveLength(2);
});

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

// A round that asked origin and got no answer.
const failedRound = (f: CrewInHub) => valueOf(bookkeeping.markTried(f.crews.hub, f.crews.project, f.now(), "Could not resolve host"));

test("while origin is away, the worker's last known commit still counts and nobody says that it is lost", async () => {
  const f = await inCloud();
  f.later(3);
  failedRound(f);
  const said = await f.tick("--no-launch");
  expect(said).not.toContain("could not be read");
  expect(f.row().state).toBe("started");
});

test("one whose time is up during an outage stays until origin was asked again, so its last push comes home", async () => {
  const f = await inCloud();
  await f.giveUp();
  f.later(6);
  failedRound(f);
  expect(await f.tick("--no-launch")).toContain("origin has not answered since its time was up");
  expect(f.row().state).toBe("started");
  f.origin.log += "\x1ec2\x1fLast\x1fSaved in time\x1f";
  f.origin.tip = "c2";
  f.round();
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w => ({ ...w, cloud: { ...w.cloud!, carried: "c2" } })) } })));
  await f.tick("--no-launch");
  expect([f.row().state, f.row().cloud?.lastWords?.text]).toEqual(["ended", expect.stringContaining("Saved in time")]);
});
