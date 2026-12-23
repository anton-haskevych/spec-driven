import { expect, test } from "bun:test";
import { closeSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { change } from "../hub/change";
import { eventsAfter } from "../hub/events";
import { openHub, read, type Hub } from "../hub/open";
import { waitForEvents } from "../hub/wait";
import { event, hubFolder, say, valueOf } from "./hub-fixture";

const REPLACED = { ok: false as const, reason: "The hub was replaced. Run this again." };
const ROWS = 200;
const row = (i: number) => `row-${String(i).padStart(4, "0")}`;

function fill(hub: Hub) {
  valueOf(change(hub, () => ({
    ok: true, value: 0, events: [event("filled")],
    unsent: Array.from({ length: ROWS }, (_, i) => ({ project: "p", commonDir: "/p/.git", kind: "tick", args: row(i) + "x".repeat(300), actor: "anton", marker: String(i) })),
  })));
}

const kept = (hub: Hub) => valueOf(read(hub, (db) => db.query<{ args: string }, []>("SELECT args FROM unsent ORDER BY id").all())).map(({ args }) => args.slice(1, 9));

function filledFile(home: ReturnType<typeof hubFolder>) {
  const hub = valueOf(openHub(home.root));
  fill(hub);
  hub.close();
  home.raw((db) => db.run("PRAGMA wal_checkpoint(TRUNCATE)"));
  return readFileSync(home.file());
}

function overwrite(file: string, offset: number, length: number) {
  const handle = openSync(file, "r+");
  writeSync(handle, Buffer.alloc(length, 0x41), 0, length, offset);
  closeSync(handle);
}

test("damage found while working starts a new hub with the rows that can still be read", () => {
  using home = hubFolder();
  const bytes = filledFile(home);
  const page = Math.floor(bytes.indexOf(row(ROWS / 2)) / 4096);
  overwrite(home.file(), page * 4096, 4096);

  const damaged = home.open();
  expect(damaged.number).toBe(1);
  const everything = read(damaged, (db) => db.query("SELECT args FROM unsent").all());
  expect(everything).toEqual({ ok: false, reason: `The hub was damaged. ${REPLACED.reason}` });

  const fresh = home.open();
  expect(fresh.number).toBe(2);
  expect(fresh.id).not.toBe(damaged.id);
  const rows = kept(fresh);
  expect(rows).toContain(row(0));
  expect(rows).toContain(row(ROWS - 1));
  expect(rows).not.toContain(row(ROWS / 2));
  expect(rows.length).toBeGreaterThan(ROWS - 30);
  expect(valueOf(eventsAfter(fresh, { hub: damaged.id, seq: 1 })).reload).toBeTrue();
});

test("a session that has the old file open stops at its next write, read or poll", async () => {
  using home = hubFolder();
  const old = home.open();
  const waiting = waitForEvents(old, { hub: old.id, seq: 0 }, { everyMs: 1 });
  writeFileSync(home.file("hub-2.sqlite"), "");
  expect(await waiting).toEqual(REPLACED);
  expect(say(old, "lost")).toEqual(REPLACED);
  expect(read(old, () => 0)).toEqual(REPLACED);
});

test("a write that ends after the new file appeared is reported as not saved", () => {
  using home = hubFolder();
  const late = change(home.open(), () => {
    writeFileSync(home.file("hub-2.sqlite"), "");
    return { ok: true, value: 0, events: [event("late")] };
  });
  expect(late).toEqual(REPLACED);
});

test("a replacement that was interrupted is finished by the next one who opens it, and keeps old plugins out", () => {
  using home = hubFolder();
  filledFile(home);
  writeFileSync(home.file("hub-2.sqlite"), "");
  expect(kept(home.open())).toHaveLength(ROWS);

  home.raw((db) => db.run("UPDATE meta SET value = '99' WHERE key = 'min_writer'"), "hub-2.sqlite");
  writeFileSync(home.file("hub-3.sqlite"), "");
  expect(openHub(home.root)).toEqual({ ok: false, reason: expect.stringContaining("older plugin") });
});

test("processes that find the damage together make one new hub and lose nothing in it", async () => {
  using home = hubFolder();
  writeFileSync(home.file(), "this is not a database ".repeat(500));
  const children = Array.from({ length: 6 }, (_, i) =>
    Bun.spawn([process.execPath, join(import.meta.dir, "hub-writer.ts"), home.root, `w${i}`, "5"], { stdout: "ignore", stderr: "pipe" }));
  for (const child of children) expect(await child.exited, await new Response(child.stderr).text()).toBe(0);
  expect(readdirSync(home.root).filter((name) => name.endsWith(".sqlite")).sort()).toEqual(["hub-2.sqlite", "hub.sqlite"]);
  expect(valueOf(eventsAfter(home.open(), { hub: home.open().id, seq: 0 })).events).toHaveLength(30);
}, 30_000);

test("a file a newer plugin wrote is never replaced", () => {
  using home = hubFolder();
  filledFile(home);
  home.raw((db) => { db.run("PRAGMA user_version = 99"); db.run("PRAGMA wal_checkpoint(TRUNCATE)"); });
  const bytes = readFileSync(home.file());
  overwrite(home.file(), bytes.indexOf("CREATE TABLE unsent") + "CREATE ".length, "TABLE".length);
  expect(() => home.raw((db) => db.query("SELECT 1 FROM unsent").all())).toThrow("malformed");
  expect(openHub(home.root)).toEqual({ ok: false, reason: expect.stringContaining("older plugin") });
  expect(readdirSync(home.root)).not.toContain("hub-2.sqlite");
});
