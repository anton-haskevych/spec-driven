import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { change } from "../hub/change";
import type { Hub } from "../hub/open";
import { serializeDoc } from "../record/document";
import { changesAt } from "../record/changes-here";
import type { SenderStart } from "../record/sending-turn";
import { takeSending } from "../record/sending-turn";
import { giveUp, unsentChanges } from "../record/unsent";
import type { RecordPlan } from "../record/write";
import { sendGroup, type SendPorts } from "../sync/send";
import { waitForTurn } from "../sync/wait-for-turn";
import { bookkeeping } from "../hub/change";
import { event, hubFolder, valueOf } from "./hub-fixture";
import { docOf, fakeRecord, historyOf, seedRecord } from "./fake-record";
import { processHolder } from "../core/pid-file";

// Plugins before writer 4 can't read an edit that says what it was made on, and would drop it. They go on until somebody
// here saves the first one.

const planners = { line: (args: unknown): RecordPlan => (view) => {
  const { text } = args as { text: string }, { lines } = view.doc("list.json") as { lines: string[] };
  return lines.includes(text) ? { unchanged: true } : text === "no" ? { refused: "not this one" } : { ops: [{ op: "update", path: "list.json", patch: { lines: [...lines, text] } }] };
} };
const planning = { planners, validate: () => [] };
const floor = (hub: Hub) => hub.db.query("SELECT value FROM meta WHERE key = 'min_writer'").get();

function computer(home: ReturnType<typeof hubFolder>, { alive = true } = {}) {
  const hub = home.open(), started: SenderStart[] = [];
  home.raw((db) => {
    db.run("INSERT OR IGNORE INTO synced (project, record_tip) VALUES ('crm', 't1')");
    db.run("INSERT OR IGNORE INTO documents (project, path, version, body) VALUES ('crm', 'list.json', 'v', '{\"lines\":[\"old\"]}')");
    db.run("INSERT OR IGNORE INTO clones (common_dir, project, main_dir) VALUES (?, 'other', '/other'), (?, 'idle', '/idle')", [home.root, home.root + "/idle"]);
  });
  const changes = changesAt({ project: "crm", commonDir: "/crm/.git", on: (work) => work(hub), start: (start) => void started.push(start), pause: async () => {}, isThere: () => alive });
  const save = async (text: string, needsWriter?: number) => {
    const args = { text }, saved = changes.save({ command: "line", args }, planners.line(args), planning, needsWriter === undefined ? {} : { needsWriter });
    if (saved.kind === "saved") await saved.send?.();
    return saved.kind;
  };
  return { hub, changes, started, save };
}

test("only saving such an edit stops older versions, never reading, refusing or finding nothing to do", async () => {
  using home = hubFolder();
  const mac = computer(home);
  expect([await mac.save("plain"), await mac.save("old", 4), await mac.save("no", 4)]).toEqual(["saved", "unchanged", "refused"]);
  mac.changes.displaced();
  expect(floor(mac.hub)).toEqual({ value: "2" });
  await mac.save("new", 4);
  expect(floor(home.open())).toEqual({ value: "4" });
});

test("a hub that was made new after damage keeps them out while such an edit waits, also when it lost the number", async () => {
  using home = hubFolder();
  await computer(home).save("new", 4);
  home.raw((db) => db.run("DELETE FROM meta WHERE key = 'min_writer'"));
  writeFileSync(home.file("hub-2.sqlite"), "");
  const hub = home.open();
  expect(hub.number).toBe(2);
  expect([floor(hub), valueOf(unsentChanges(hub, "crm")).length]).toEqual([{ value: "4" }, 1]);
});

test("the text of a displaced edit survives damage too", async () => {
  using home = hubFolder();
  const mac = computer(home);
  await mac.save("new", 4);
  valueOf(giveUp(mac.hub, [{ id: valueOf(unsentChanges(mac.hub, "crm"))[0]!.id, keptBecause: "it changed" }]));
  writeFileSync(home.file("hub-2.sqlite"), "");
  const again = computer(home);
  expect(valueOf(again.changes.displaced())).toMatchObject([{ args: JSON.stringify({ text: "new" }), reason: "it changed" }]);
});

test("a sender that is stopped in the middle takes nothing with it: no edit is dropped, none goes ahead", async () => {
  using home = hubFolder();
  const record = fakeRecord(), mac = computer(home);
  seedRecord(record, { "list.json": { lines: ["old"] } });
  home.raw((db) => {
    db.run("UPDATE synced SET record_tip = ?", [record.tip!]);
    db.run("UPDATE documents SET body = ?", [serializeDoc({ lines: ["old"] })]);
  });
  await mac.save("before");
  const older: SendPorts = { hub: mac.hub, project: "crm", record, history: () => historyOf(record), ...planning, now: () => 1, bringOlder: async () => new Map(), bring: () => ({ kind: "pushed" }),
    // It cannot read the new one, and it may write no more.
    planners: { line: (args) => (args as { text: string }).text === "new" ? undefined : planners.line(args) },
    refresh: async () => { await mac.save("new"); home.raw((db) => db.run("UPDATE meta SET value = '99' WHERE key = 'min_writer'")); return undefined; } };
  expect((await sendGroup(older)).kind).toBe("problem");
  expect(docOf(record, "list.json")).toEqual({ lines: ["old"] });
  expect(home.raw((db) => db.query("SELECT args FROM unsent ORDER BY id").all())).toEqual([{ args: '{"text":"before"}' }, { args: '{"text":"new"}' }]);
});

test("whoever stops the older versions starts what goes on for them, in every project with something left", async () => {
  using home = hubFolder();
  const mac = computer(home);
  // A sender of an older version is at it in both projects.
  valueOf(change(mac.hub, (db) => {
    for (const project of ["crm", "other"]) takeSending(db, project, Date.now());
    db.run("INSERT INTO closings (project, session, spec, phase, common_dir, person, host, asked_at) VALUES ('other', 's', 'a', '1', '/other', 'p', 'h', 1)");
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  await mac.save("plain");
  expect(mac.started).toEqual([]);
  await mac.save("new", 4);
  expect(mac.started).toEqual([{ project: "crm", commonDir: "/crm/.git" }, { project: "other", commonDir: home.root }]);
  await mac.save("newer", 4);
  expect(mac.started).toHaveLength(2);
});

test("an older version that waits for its turn and can't take it any more is in nobody's way", async () => {
  using home = hubFolder();
  const { hub } = computer(home), now = Date.now();
  valueOf(bookkeeping.takeLease(hub, "next to send crm", processHolder(process.pid), now, 40 * 60_000));
  valueOf(change(hub, () => ({ ok: true, value: undefined, events: [event("saved")], unsent: [{ project: "crm", commonDir: "/crm/.git", kind: "line", args: {}, actor: "{}", marker: "m" }] })));
  expect(await waitForTurn({ hub, project: "crm", holder: "me", now: () => now, pause: async () => {} })).toMatchObject({ name: "send crm" });
});
