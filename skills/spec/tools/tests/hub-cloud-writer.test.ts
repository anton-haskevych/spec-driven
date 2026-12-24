import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { bookkeeping } from "../hub/change";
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
