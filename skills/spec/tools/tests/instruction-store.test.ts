import { afterEach, beforeEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { chatsOf, instructionsOf, saveNote, type Noted } from "../crew/overseer/instruction-store";
import type { CrewRun } from "../crew/rules/crews";
import { crewStore } from "../crew/crew-store";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { hubFolder, valueOf } from "./hub-fixture";

let home: ReturnType<typeof hubFolder>, hub: Hub;
beforeEach(() => { home = hubFolder(); hub = home.open(); });
afterEach(() => home[Symbol.dispose]());

const DAY = 24 * 60 * 60 * 1000;
const run = (more: Partial<CrewRun> = {}): CrewRun => ({ id: "r1", project: "crm", commonDir: "/crm/.git", spec: "tags", overseer: "a", home: "/home/.claude", runner: "anton", state: "running", workers: 1, babysitters: 1, startedAt: 100, ...more });
const start = (more?: Partial<CrewRun>) => valueOf(crewStore(hub).change((all) => ({ ok: true, value: { ...all, runs: [...all.runs, run(more)] } })));
const edit = (id: string, more: Partial<CrewRun>) => valueOf(crewStore(hub).change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((each) => each.id === id ? { ...each, ...more } : each) } })));
const chats = (id = "r1") => valueOf(chatsOf(hub, id));
const instructions = (id = "r1") => valueOf(instructionsOf(hub, id));
const rows = (file?: string) => home.raw((db) => db.query<{ n: number; session: string; open: number }, []>("SELECT n, session, until_at IS NULL AS open FROM run_overseers ORDER BY run, n").all(), file);
const KEEP = { kind: "instruction", words: "Keep it private", meaning: "No public page", forWorkers: true, replaces: [], saidIn: ["m1"] } as const;
const note = (by: string, more: Partial<Noted> = {}, id = "r1") => saveNote(hub, by, id, { keep: [], end: [], marks: [], ...more }, 200);

test("every start and takeover leaves its row, also a handoff and one by an older version", () => {
  start();
  edit("r1", { overseer: "b", home: "/other/.claude" });
  // What a version that doesn't know this table writes.
  home.raw((db) => db.run("UPDATE runs SET overseer = 'c' WHERE id = 'r1'"));
  edit("r1", { overseer: undefined, state: "paused" });
  edit("r1", { overseer: "a" });
  expect(rows()).toEqual([{ n: 1, session: "a", open: 0 }, { n: 2, session: "b", open: 0 }, { n: 3, session: "c", open: 0 }, { n: 4, session: "a", open: 1 }]);
  expect(chats()).toEqual([{ session: "b", home: "/other/.claude" }, { session: "c", home: "/other/.claude" }, { session: "a", home: "/other/.claude" }]);
});

test("a crew that ran before the table was there gets its overseer when the hub is brought up to date", () => {
  start();
  home.raw((db) => { db.run("DROP TRIGGER overseer_began"); db.run("DROP TABLE run_overseers"); db.run("PRAGMA user_version = 17"); });
  hub = home.open();
  expect(chats()).toEqual([{ session: "a", home: "/home/.claude" }]);
});

test("a chat has one mark, also when it takes the crew back or starts the next one", () => {
  start();
  valueOf(note("a", { marks: [{ session: "a", through: "m1" }] }));
  edit("r1", { overseer: "b" });
  edit("r1", { overseer: "a" });
  expect(chats()).toMatchObject([{ session: "b" }, { session: "a", notedThrough: "m1" }]);
  valueOf(note("a", { keep: [KEEP], marks: [{ session: "a", was: "m1", through: "m2" }] }));
  edit("r1", { state: "finished", finishedAt: 300 });
  start({ id: "r2", startedAt: 400 });
  expect(chats("r2")).toEqual([{ session: "a", home: "/home/.claude", notedThrough: "m2", since: 300 }]);
  expect(instructions("r2")).toEqual([]);
});

test("a note is saved whole or not at all, by the overseer only, and twice is once", () => {
  start();
  const noted = { keep: [KEEP, { ...KEEP, meaning: "Ask before sharing", why: "a customer reads it", spec: "tags", phase: "2" }], marks: [{ session: "a", through: "m1" }] };
  expect(note("b", noted)).toEqual({ ok: false, reason: "another session took this crew over" });
  expect(note("a", { ...noted, end: ["i9"] })).toEqual({ ok: false, reason: "this crew has no instruction i9" });
  expect(note("a", { ...noted, marks: [{ session: "a", was: "m0", through: "m1" }] }).ok).toBeFalse();
  expect([instructions(), chats()[0]?.notedThrough]).toEqual([[], undefined]);
  expect(note("a", noted)).toEqual({ ok: true, value: ["i1", "i2"] });
  expect(note("a", { keep: noted.keep })).toEqual({ ok: true, value: ["i1", "i2"] });
  expect(instructions()).toEqual([{ ...KEEP, replaces: [], saidIn: ["m1"], id: "i1", bySession: "a", madeAt: 200 },
    { ...KEEP, replaces: [], saidIn: ["m1"], meaning: "Ask before sharing", why: "a customer reads it", spec: "tags", phase: "2", id: "i2", bySession: "a", madeAt: 200 }]);
  valueOf(note("a", { end: ["i1"] }));
  expect(instructions().map(({ endedAt }) => endedAt)).toEqual([200, undefined]);
});

test("a person's words stay out of the events, and leave two weeks after the crew finished", () => {
  start();
  valueOf(note("a", { keep: [KEEP] }));
  expect(home.raw((db) => JSON.stringify([db.query("SELECT * FROM events").all(), db.query("SELECT * FROM unsent").all()]))).not.toContain("private");
  edit("r1", { state: "finished", finishedAt: DAY });
  valueOf(bookkeeping.pruneInstructions(hub, 14 * DAY));
  expect(instructions()).toHaveLength(1);
  valueOf(bookkeeping.pruneInstructions(hub, 16 * DAY));
  expect([instructions(), chats()]).toEqual([[], []]);
});

test("after damage the instructions and the marks come back, and no overseer is counted twice", () => {
  start();
  edit("r1", { overseer: "b" });
  valueOf(note("b", { keep: [KEEP], marks: [{ session: "b", through: "m1" }] }));
  const before = [rows(), chats(), instructions()];
  // An empty file after it is a replacement that somebody began.
  writeFileSync(home.file("hub-2.sqlite"), "");
  hub = home.open();
  expect([rows("hub-2.sqlite"), chats(), instructions()]).toEqual(before);
});
