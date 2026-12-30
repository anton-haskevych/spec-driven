import { expect, test } from "bun:test";
import { chmodSync, readdirSync } from "node:fs";
import { openHub, read, type Hub } from "../hub/open";
import { sqliteProblem } from "../hub/problems";
import { change } from "../hub/change";
import { event, hubFolder, say, valueOf } from "./hub-fixture";

const OLD_PLUGIN = { ok: false as const, reason: expect.stringMatching(/older plugin.*[Rr]estart.*\/spec again/) as string };

test("a hub is durable, shared by every opener, and writable only through its two ways", () => {
  using home = hubFolder({ asReleased: true });
  const [first, second] = [home.open(), home.open()];
  expect(second.id).toBe(first.id);
  expect(second.db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
  expect(second.db.query("PRAGMA synchronous").get()).toEqual({ synchronous: 2 });
  valueOf(say(first, "one"));
  expect(() => first.db.run("DELETE FROM events")).toThrow("readonly");
});

test("an SQLite that can damage the file is refused with what to update", () => {
  for (const version of ["3.44.6", "3.44.9", "3.50.7", "3.51.3", "3.54.0", "4.0.0"]) expect(sqliteProblem(version, "linux"), version).toBeUndefined();
  for (const version of ["3.43.9", "3.44.5", "3.46.0", "3.50.6", "3.51.2"]) expect(sqliteProblem(version, "linux"), version).toContain("Bun");
  expect(sqliteProblem("3.51.0", "darwin")).toContain("Update macOS");
});

test("an older plugin can't open the hub, and one that has it open when the limit rises can't write", () => {
  using home = hubFolder();
  const [old, other] = [home.open(), home.open()];
  valueOf(say(other, "news"));
  home.raw((db) => db.run("UPDATE meta SET value = '99' WHERE key = 'min_writer'"));
  expect(say(old, "wrong")).toEqual(OLD_PLUGIN);
  expect(openHub(home.root)).toEqual(OLD_PLUGIN);
  expect(home.raw((db) => db.query("SELECT text FROM events").all())).toEqual([{ text: "news" }]);
});

test("a hub from before a column was added gets it and keeps its rows", () => {
  using home = hubFolder();
  valueOf(say(home.open(), "kept"));
  home.raw((db) => {
    db.run("INSERT INTO pulls (project, number, state) VALUES ('p', 7, 'OPEN')");
    db.run("ALTER TABLE pulls DROP COLUMN answer");
    db.run("ALTER TABLE synced DROP COLUMN prs_tried_at");
    db.run("PRAGMA user_version = 3");
  });
  const hub = home.open();
  expect(hub.db.query("SELECT number, state, answer FROM pulls").all()).toEqual([{ number: 7, state: "OPEN", answer: null }]);
  expect(hub.db.query("SELECT prs_tried_at FROM synced").all()).toEqual([]);
  expect(hub.db.query("SELECT text FROM events").all()).toEqual([{ text: "kept" }]);
});

// Two branches raised the number side by side. 31 is the one that came to main first, without this column.
test("a hub at 31 gets what the authors of waiting changes saw, and keeps those changes", () => {
  using home = hubFolder();
  home.open();
  home.raw((db) => {
    db.run("INSERT INTO unsent (project, common_dir, kind, args, actor, made_at, marker) VALUES ('p', '/p/.git', 'tick', '{}', '{}', 1, 'm')");
    db.run("ALTER TABLE unsent DROP COLUMN made_on");
    db.run("PRAGMA user_version = 31");
  });
  expect(home.open().db.query("SELECT marker, made_on FROM unsent").all()).toEqual([{ marker: "m", made_on: null }]);
});

// 17 is what 2.107 leaves on every computer.
test("a hub at 17 gets all that a new one has, and its crew keeps its number of cloud workers", () => {
  using home = hubFolder();
  using fresh = hubFolder();
  const shape = ({ db }: Hub) => db.query(`SELECT name, type, (SELECT group_concat(name) FROM (SELECT name FROM pragma_table_info(m.name) ORDER BY name)) AS columns
    FROM sqlite_master m WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name`).all();
  home.open();
  home.raw((db) => {
    for (const trigger of ["overseer_began", "overseer_changed"]) db.run(`DROP TRIGGER ${trigger}`);
    for (const table of ["run_overseers", "run_instructions", "rotations"]) db.run(`DROP TABLE ${table}`);
    db.run("ALTER TABLE workers DROP COLUMN known_instructions");
    db.run("ALTER TABLE runs DROP COLUMN cloud_refill");
    db.run("INSERT INTO runs (id, project, common_dir, overseer, runner, state, workers, babysitters, started_at, cloud_workers) VALUES ('r1', 'p', '/p/.git', 'a', 'anton', 'running', 2, 1, 5, 4)");
    db.run("PRAGMA user_version = 17");
  });
  const hub = home.open();
  expect(shape(hub)).toEqual(shape(fresh.open()));
  expect(hub.db.query("SELECT r.cloud_workers, o.session, o.from_at FROM runs r JOIN run_overseers o ON o.run = r.id").all()).toEqual([{ cloud_workers: 4, session: "a", from_at: 5 }]);
});

test("a full disk says so, keeps what was there and starts no replacement", () => {
  using home = hubFolder();
  const hub = home.open();
  valueOf(say(hub, "before"));
  hub.db.run("PRAGMA max_page_count = 1");
  const full = change(hub, () => ({ ok: true, value: 0, events: Array.from({ length: 50 }, () => event("x".repeat(2000))) }));
  expect(full).toEqual({ ok: false, reason: expect.stringContaining("disk is full") });
  hub.db.run("PRAGMA max_page_count = 100000");
  valueOf(say(hub, "after"));
  expect(valueOf(read(hub, (db) => db.query("SELECT text FROM events").all()))).toEqual([{ text: "before" }, { text: "after" }]);
  expect(readdirSync(home.root)).not.toContain("hub-2.sqlite");
});

test("a folder that can't be written is named, for a new hub and an existing one", () => {
  using home = hubFolder();
  const refusal = { ok: false as const, reason: `Can't write to ${home.root}. In Codex, allow that folder in its permissions, then try again.` };
  const locked = <T>(work: () => T) => {
    for (const file of readdirSync(home.root)) chmodSync(home.file(file), 0o444);
    chmodSync(home.root, 0o555);
    try { return work(); } finally {
      chmodSync(home.root, 0o755);
      for (const file of readdirSync(home.root)) chmodSync(home.file(file), 0o644);
    }
  };
  expect(locked(() => openHub(home.root))).toEqual(refusal);
  valueOf(openHub(home.root)).close();
  const opened = locked(() => openHub(home.root));
  const written = opened.ok ? locked(() => say(opened.value, "no")) : opened;
  if (opened.ok) opened.value.close();
  expect(written).toEqual(refusal);
  expect(readdirSync(home.root)).not.toContain("hub-2.sqlite");
});
