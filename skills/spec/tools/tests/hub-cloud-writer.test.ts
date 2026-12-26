import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { workerRow } from "../crew/actions/worker-row";
import { crewStore } from "../crew/crew-store";
import type { Worker } from "../crew/rules/crews";
import { bookkeeping } from "../hub/change";
import { WRITER } from "../hub/schema";
import type { Hub } from "../hub/open";
import { hubFolder, valueOf } from "./hub-fixture";

// Plugins before writer 3 take a cloud worker for one that is gone. They go on until somebody here starts one.

const asked = (hub: Hub) => hub.db.query("SELECT key, value FROM meta WHERE key LIKE 'min_writer%' ORDER BY key").all();

test("a new hub, and the move out of old files, stop nobody who can write the hub", () => {
  using home = hubFolder();
  const hub = home.open();
  expect(valueOf(bookkeeping.stopOlderPlugins(hub, 5))).toBe(0);
  expect(asked(hub)).toEqual([{ key: "min_writer", value: "2" }]);
});

test("the first cloud launch stops them for good, says so once, and leaves the time of the move alone", () => {
  using home = hubFolder();
  home.open();
  home.raw((db) => db.run("UPDATE meta SET value = '1' WHERE key = 'min_writer'"));
  const hub = home.open();
  valueOf(bookkeeping.stopOlderPlugins(hub, 5));
  expect([valueOf(bookkeeping.stopPluginsWithoutCloud(hub)), valueOf(bookkeeping.stopPluginsWithoutCloud(hub))]).toEqual([true, false]);
  expect(valueOf(bookkeeping.stopOlderPlugins(hub, 9))).toBe(5);
  expect(asked(hub)).toEqual([{ key: "min_writer", value: "3" }, { key: "min_writer_since", value: "5" }]);
});

test("a hub that was made new after damage keeps them out while it has a cloud worker, also when it lost the number", () => {
  using home = hubFolder();
  home.open();
  home.raw((db) => {
    db.run("INSERT INTO workers (id, project, host, kind, spec, target, title, made_at, state, cloud) VALUES ('w1', 'p', 'claude', 'execute', 'tags', '1', 't', 1, 'started', '{}')");
    db.run("DELETE FROM meta WHERE key = 'min_writer'");
  });
  writeFileSync(home.file("hub-2.sqlite"), "");
  expect(asked(home.open())).toEqual([{ key: "min_writer", value: "3" }]);
});

for (const mode of ["move", "launch"]) test("a bound " + mode + " fences existing Claude-only connections and survives metadata loss", () => {
  using home = hubFolder();
  const hub = home.open(), stale = home.open(), store = crewStore(hub);
  const binding = { host: "codex", home: "/other" } as const;
  const row: Worker = { id: "w1", project: "p", kind: "execute", spec: "alpha", target: "1", title: "t", madeAt: 1, state: "started",
    ...(mode === "move" ? { host: "claude", moveToCloud: { notes: [], destination: binding } }
      : { host: binding.host, cloud: { branch: "trial", profile: { home: binding.home } } }) };
  valueOf(store.change(all => ({ ok: true, value: { ...all, workers: [row] } })));
  expect(workerRow(crewStore(stale), "old", row.id).save(row, { ...row, moveToCloud: { notes: ["wrong"] } })).toBeDefined();
  expect(asked(stale)).toEqual([{ key: "min_writer", value: "5" }]);
  home.raw(db => db.run("DELETE FROM meta WHERE key = 'min_writer'"));
  writeFileSync(home.file("hub-2.sqlite"), "");
  const recovered = home.open();
  expect(asked(recovered)).toEqual([{ key: "min_writer", value: "5" }]);
  expect(crewStore(recovered).read().workers).toEqual([row]);
  expect(crewStore(stale).change(all => ({ ok: true, value: all })).ok).toBeFalse();
});

test("a saved refill protects an empty crew through replacement and unreadable intent can be turned off", () => {
  using home = hubFolder();
  const hub = home.open(), store = crewStore(hub);
  const cloudRefill = { host: "codex", home: "/bound", limit: "uncapped" } as const;
  const run = { id: "r", project: "p", commonDir: "/p", runner: "me", state: "running", workers: 0, babysitters: 0, startedAt: 1, cloudRefill } as const;
  valueOf(store.change(rows => ({ ok: true, value: { ...rows, runs: [run] } })));
  expect(asked(hub)).toEqual([{ key: "min_writer", value: "6" }]);
  home.raw(db => db.run("DELETE FROM meta WHERE key = 'min_writer'"));
  writeFileSync(home.file("hub-2.sqlite"), "");
  const recovered = home.open(), after = crewStore(recovered);
  expect(asked(recovered)).toEqual([{ key: "min_writer", value: "6" }]);
  expect(after.read().runs).toEqual([run]);
  home.raw(db => db.run("UPDATE runs SET cloud_refill = '{'"), "hub-2.sqlite");
  expect(after.read().runs[0]?.cloudRefill).toBe("invalid");
  valueOf(after.change(rows => ({ ok: true, value: { ...rows, runs: [{ ...run, cloudRefill: undefined, cloudWorkers: 0 }] } })));
  expect(after.read().runs[0]?.cloudRefill).toBeUndefined();
});

test("a connected writer checks the floor again before applying a change", () => {
  using home = hubFolder();
  const stale = crewStore(home.open());
  home.raw(db => db.run("UPDATE meta SET value=? WHERE key='min_writer'", [String(WRITER + 1)]));
  const refused = stale.change(() => { throw Error("should not run"); });
  expect(refused).toMatchObject({ ok: false, reason: expect.stringContaining("older") });
});
