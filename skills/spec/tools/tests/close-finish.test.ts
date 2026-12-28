import { expect, test } from "bun:test";
import type { RemoteFacts } from "../close/facts";
import { finishWork, type Closing } from "../close/finish";
import type { Step } from "../close/step-rules";
import { closeSentence } from "../close/sentence";
import { failed, ok, onBranch, worked } from "./close-facts";

function world({ dies = {}, there = {} }: { dies?: { at?: number; done?: boolean }; there?: Partial<RemoteFacts> } = {}) {
  const now = { statusDue: true, commits: 2, docs: true, isStarted: false, held: ["4"], hasSession: true, isTidy: false, pruned: 0 };
  let effects = 0, lives = 1;
  const steps: Step[] = [];
  const effect = (change: () => void) => {
    const isLast = lives === 1 && effects++ === dies.at;
    if (isLast && !dies.done) throw Error("killed");
    change();
    if (isLast) throw Error("killed");
  };
  const isSent = () => now.commits === 0 && !now.docs && !now.isStarted && !now.statusDue;
  const closing: Closing = {
    look: async () => onBranch({ unfinishedSave: ok(now.isStarted) }, {
      ...now.statusDue && { statusDue: "active" as const }, unpushed: ok({ commits: now.commits, code: [] }), pendingDocs: ok(now.docs ? ["docs/specs/x/design.md"] : []),
      worked: ok([worked({ isHeld: now.held.length > 0 })]), ...there }),
    passedOn: () => undefined,
    stillHeld: () => ok(now.held),
    async run(step) {
      steps.push(step);
      switch (step) {
        case "set-status": effect(() => { now.statusDue = false; }); break;
        case "send":
          effect(() => { now.isStarted = true; });
          effect(() => { now.commits = 0; });
          effect(() => { now.docs = false; });
          effect(() => { now.isStarted = false; });
          break;
        case "tidy": effect(() => { now.isTidy = true; }); break;
        case "give-back":
          expect(isSent(), "a phase is given back only when nothing is left here").toBe(true);
          effect(() => { now.held = []; });
          break;
        case "end-session":
          expect(now.held, "a session ends only without a phase").toEqual([]);
          effect(() => { now.hasSession = false; });
          break;
        case "clean-up": effect(() => { now.pruned = 1; });
      }
      return step;
    },
  };
  return { now, steps, closing, count: () => effects, again: () => { lives++; } };
}
const sentenceOf = async (closing: Closing) => {
  const finished = await finishWork(closing);
  return typeof finished === "string" ? finished : closeSentence(finished.verdict);
};

test("a finish that died anywhere ends the same when it runs again", async () => {
  const whole = world(), sentence = await sentenceOf(whole.closing), effects = whole.count();
  expect(whole.steps).toEqual(["set-status", "send", "give-back", "tidy", "end-session", "clean-up"]);
  expect(whole.now).toEqual({ statusDue: false, commits: 0, docs: false, isStarted: false, held: [], hasSession: false, isTidy: true, pruned: 1 });
  expect(sentence).toStartWith("Yes, you can close. Phase 4 is handed off with 2 of 5 tasks done");
  for (let at = 0; at < effects; at++) for (const done of [false, true]) {
    const w = world({ dies: { at, done } });
    await expect(finishWork(w.closing)).rejects.toThrow("killed");
    w.again();
    expect([await sentenceOf(w.closing), w.now], `killed at effect ${at}, ${done ? "after" : "before"} it`).toEqual([sentence, whole.now]);
  }
});

test("what the agent or the remote still owes is told at once, and nothing is begun", async () => {
  for (const there of [{ doctor: ["CLAUDE.md: no status"] }, { board: failed("the hub is locked") }]) {
    const w = world({ there });
    const finished = await finishWork(w.closing);
    expect(w.steps).toEqual([]);
    expect(typeof finished === "string" ? [] : finished.verdict.open.map(({ code }) => code)).toContain("unpushed");
  }
});

test("a step that comes to nothing keeps the phase, and the finish says what is left", async () => {
  const w = world();
  const run = w.closing.run;
  let sends = 0;
  const refusing = (refused: Step): Closing => ({ ...w.closing, async run(step, facts) {
    if (step !== refused) return run(step, facts);
    if (step === "send") {
      sends++;
      return { report: "send: refused", kind: "stopped" as const };
    }
    return `${step}: refused`;
  } });
  const unsent = await finishWork(refusing("send"));
  expect(sends).toBe(1);
  expect(unsent).toMatchObject({ verdict: { kind: "blocked" }, said: ["set-status", "send: refused"] });
  expect(typeof unsent === "string" ? [] : unsent.verdict.open.map(point => point.code)).not.toContain("status");
  expect(w.now).toMatchObject({ held: ["4"], hasSession: true, commits: 2 });
  expect(await sentenceOf(refusing("give-back"))).toBe("Not yet: this session still has phase 4.");
  expect(w.now).toMatchObject({ hasSession: true, pruned: 0 });
  expect(await finishWork({ ...w.closing, stillHeld: () => failed("the hub is locked") })).toMatchObject({ verdict: { kind: "blocked" } });
  expect(w.now.hasSession, "nobody could tell whether it went").toBe(true);
});

test("settling a previous send allows the newer work to leave before release", async () => {
  const w = world();
  w.now.isStarted = true;
  const result = await finishWork({ ...w.closing, async run(step, facts) {
    if (step === "send" && w.now.isStarted) {
      w.now.isStarted = false;
      return { kind: "recovered" as const, report: "previous send confirmed" };
    }
    return w.closing.run(step, facts);
  } });
  expect(result).toMatchObject({ verdict: { kind: "safe" }, said: ["set-status", "send", "give-back", "tidy", "end-session", "clean-up"] });
});

test("whoever lost the phase only ends the session, also when that happens on the way", async () => {
  for (const after of [0, 1]) {
    const w = world();
    const passedOn = () => {
      if (w.steps.length < after) return undefined;
      w.now.held = [];
      return "Taras has phase 4 now";
    };
    expect(await sentenceOf({ ...w.closing, passedOn })).toContain("Taras has phase 4 now.");
    expect(w.steps).toEqual([...after ? ["set-status" as const] : [], "end-session", "clean-up"]);
    expect(w.now.commits).toBe(2);
  }
});

test("a session with a phase of another spec goes on", async () => {
  const w = world({ there: { elsewhere: [{ spec: "y", phase: "1" }] } });
  await finishWork(w.closing);
  expect(w.now).toMatchObject({ held: [], hasSession: true });
});

test("inferred closure never sends a blanket status edit or holds a finished session", async () => {
  const w = world({ there: { statusDue: "done" } });
  Object.assign(w.now, { commits: 0, docs: false, statusDue: false });
  const result = await finishWork(w.closing);
  expect(result).toMatchObject({ verdict: { kind: "safe" } });
  expect(w.steps).not.toContain("set-status");
  expect(w.steps).toContain("give-back");
});
