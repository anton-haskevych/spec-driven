import { expect, test } from "bun:test";
import type { Crews, CrewRun } from "../crew/rules/crews";
import { afterLook, afterStartOf, beginRotation, changeRotation, openRotation, roleOf, takeOverCrew, type Rotation } from "../crew/rules/rotation";
import type { StartFate } from "../crew/rules/start-fate";
import { finish, handOff, pause, resumeCrew } from "../crew/rules/takeover";
import type { Liveness } from "../runtime/liveness";
import { valueOf } from "./hub-fixture";

const MADE = 1_000_000, MINUTE = 60_000;
const OLD = "aaaaaaaa-old", NEXT = "bbbbbbbb-next", OTHER = "cccccccc-other";
const RUN: CrewRun = { id: "r1", project: "crm", commonDir: "/crm/.git", spec: "reports", overseer: OLD, runner: "anton", state: "running", workers: 2, babysitters: 1, startedAt: 1 };
const start = { title: "reports oversee-crew 2", cwd: "/crm", sentAt: new Date(MADE).toISOString() };
const STARTING: Rotation = { id: "x1", run: "r1", n: 2, byOverseer: OLD, title: start.title, stage: "starting", sender: "p1", madeAt: MADE, start };
const STARTED: Rotation = { ...STARTING, stage: "started", session: "bbbbbbbb" };
const crews = (rotations: Rotation[] = [], run: Partial<CrewRun> = {}, more: CrewRun[] = []): Crews => ({ runs: [...more, { ...RUN, ...run }], workers: [], claims: [], queue: { places: [] }, rotations });
const running: Liveness = { kind: "running" }, ended: Liveness = { kind: "ended", proof: "process-gone" }, unknown: Liveness = { kind: "unknown", reason: "no list" };

const begin = (all: Crews, by = OLD, overseers = 1) => beginRotation(all, { id: "x9", run: "r1", by, sender: "p9", overseers, titled: (n) => `reports oversee-crew ${n}` }, MADE);
const take = (all: Crews, by: string, more: { asked?: boolean; overseer?: Liveness; next?: string } = {}) =>
  takeOverCrew(all, "r1", { by, asked: false, overseer: running, ...more });
const stages = (all: Crews) => all.rotations.map(({ stage }) => stage);

test("only the current overseer of a crew that goes on begins a rotation, also of a paused one", () => {
  expect(valueOf(begin(crews())).rotations).toEqual([{ id: "x9", run: "r1", n: 2, byOverseer: OLD, title: start.title, stage: "starting", sender: "p9", madeAt: MADE }]);
  expect(begin(crews([], { state: "paused" })).ok).toBeTrue();
  for (const refused of [begin(crews(), OTHER), begin(crews([], { state: "finished" })), begin(crews([], { overseer: undefined }))]) expect(refused.ok).toBeFalse();
});

test("an open one is joined, one that no longer counts makes room, and no number comes twice on a spec", () => {
  expect(valueOf(begin(crews([STARTED]))).rotations).toEqual([STARTED]);
  const taken = valueOf(begin(crews([STARTED], { overseer: OTHER }), OTHER, 2));
  expect(taken.rotations.map(({ stage, n }) => [stage, n])).toEqual([["cancelled", 2], ["starting", 3]]);
  const again = crews([{ ...STARTED, run: "r0", n: 6, stage: "done" }], {}, [{ ...RUN, id: "r0", state: "finished" }]);
  expect(valueOf(begin(again)).rotations.at(-1)?.n).toBe(7);
});

// Every row of technical.md §5 that is about what was seen.
const seen: [string, Rotation, StartFate | Liveness, number, Partial<Rotation> | undefined][] = [
  ["started", STARTING, { kind: "confirmed", start: { id: "bbbbbbbb" } }, 0, { stage: "started", session: "bbbbbbbb" }],
  ["not started", STARTING, { kind: "never", reason: "no such folder" }, 0, { stage: "cancelled", why: "no such folder" }],
  ["no answer", STARTING, { kind: "unknown", reason: "?" }, 9, undefined],
  ["no answer in time", STARTING, { kind: "unknown", reason: "?" }, 10, { stage: "cancelled" }],
  ["found late, so that it can be stopped", STARTING, { kind: "confirmed", start: { id: "bbbbbbbb" } }, 11, { stage: "started" }],
  ["still running", STARTED, running, 9, undefined],
  ["unreadable", STARTED, unknown, 9, undefined],
  ["ended", STARTED, ended, 1, { stage: "cancelled" }],
  ["time is over", STARTED, running, 10, { stage: "cancelled" }],
];
test.each(seen)("what is seen: %s", (_, row, saw, minutes, expected) => {
  const now = MADE + minutes * MINUTE;
  const after = saw.kind === "confirmed" || saw.kind === "never" || row.stage === "starting" ? afterStartOf(row, saw as StartFate, now) : afterLook(row, saw as Liveness, now);
  if (expected) expect(after).toMatchObject(expected);
  else expect(after).toBeUndefined();
});

test("the started session takes over, and its rotation is done in the same change. A pause stays", () => {
  for (const state of ["running", "paused"] as const) {
    const after = valueOf(take(crews([STARTED], { state }), NEXT));
    expect(after.runs).toMatchObject([{ overseer: NEXT, state }]);
    expect(after.rotations).toMatchObject([{ stage: "done", session: NEXT }]);
    expect(valueOf(take(after, NEXT))).toEqual(after);
  }
});

test("a start without an answer is settled by whoever was started, once the host has said that it is this one", () => {
  expect(take(crews([STARTING]), NEXT).ok).toBeFalse();
  expect(valueOf(take(crews([STARTING]), NEXT, { next: "x1" })).rotations).toMatchObject([{ stage: "done", session: NEXT }]);
  // Somebody saved meanwhile that another session came of it.
  expect(take(crews([STARTED]), OTHER, { next: "x1" }).ok).toBeFalse();
});

test("nobody else gets it that way, and whoever takes it otherwise ends the rotation", () => {
  expect(take(crews([STARTED]), OTHER).ok).toBeFalse();
  const asked = valueOf(take(crews([STARTED]), OTHER, { asked: true }));
  expect([asked.runs[0]?.overseer, ...stages(asked)]).toEqual([OTHER, "cancelled"]);
  expect(take(asked, NEXT, { asked: true })).toMatchObject({ ok: false, reason: expect.stringContaining("came too late") });
  // Back to the first one within the ten minutes: the old row stays closed.
  const back = valueOf(take(asked, OLD, { asked: true }));
  expect([openRotation(back, back.runs[0]!), take(back, NEXT).ok]).toEqual([undefined, false]);
});

test("a chat that came too late is refused whatever it says, the current overseer never", () => {
  const late: [string, Crews][] = [
    ["cancelled", crews([{ ...STARTED, stage: "cancelled" }])],
    ["taken by an older version, which closes no row", crews([STARTED], { overseer: OTHER })],
    ["handed off", crews([STARTED], { overseer: undefined, state: "paused" })],
    ["finished", crews([STARTED], { state: "finished" })],
  ];
  for (const [why, all] of late) {
    expect(roleOf(all, NEXT)?.kind, why).toBe("late");
    expect(take(all, NEXT, { asked: true, overseer: ended }).ok, why).toBeFalse();
    expect(roleOf(all, OTHER), why).toBeUndefined();
  }
  // It took over with an older version, or was the overseer once and somebody wants it back.
  expect(roleOf(crews([STARTED], { overseer: NEXT }), NEXT)).toBeUndefined();
  const once = crews([{ ...STARTED, stage: "done" }], { overseer: OTHER });
  expect(take(once, NEXT, { asked: true }).ok).toBeTrue();
});

test("the overseer that waits can still change its limits, pause and go on", () => {
  const all = crews([STARTED]);
  expect(valueOf(takeOverCrew(all, "r1", { by: OLD, asked: false, overseer: running }, { workers: 5 }))).toMatchObject({ runs: [{ workers: 5 }], rotations: [STARTED] });
  const paused = { ...all, runs: [valueOf(pause(RUN))] };
  expect(openRotation(paused, paused.runs[0]!)).toBe(STARTED);
  expect(openRotation(all, valueOf(resumeCrew(paused.runs[0]!, OLD)))).toBe(STARTED);
  expect(openRotation(all, valueOf(handOff(RUN, OLD)))).toBeUndefined();
  expect(openRotation(all, valueOf(finish(RUN, OLD, 1)))).toBeUndefined();
});

test("a row goes only forward, and nothing is sent for a rotation that no longer counts", () => {
  const { start: _, ...unsent } = STARTING;
  expect(changeRotation(crews([unsent]), unsent, STARTING).ok).toBeTrue();
  expect(changeRotation(crews([unsent], { overseer: OTHER }), unsent, STARTING).ok).toBeFalse();
  for (const [from, to] of [["cancelled", "started"], ["done", "cancelled"], ["started", "starting"], ["started", "done"]] as const) {
    const row = { ...STARTED, stage: from }, all = crews([row]);
    expect(changeRotation(all, row, { ...row, stage: to }).ok, `${from} to ${to}`).toBeFalse();
  }
});
