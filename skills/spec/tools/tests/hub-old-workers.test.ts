import { expect, test } from "bun:test";
import { crewStore } from "../crew/crew-store";
import type { Worker } from "../crew/rules/crews";
import { hubFolder } from "./hub-fixture";

// The table of 2.103.0 and one of its rows, as SQL, so nothing of today's code writes them.
const TABLE = `CREATE TABLE workers (id TEXT PRIMARY KEY, project TEXT NOT NULL, run TEXT, host TEXT NOT NULL, kind TEXT NOT NULL, spec TEXT NOT NULL, target TEXT NOT NULL,
  title TEXT NOT NULL, made_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('starting', 'uncertain', 'started', 'ended', 'released', 'withdrawn')),
  slot INTEGER CHECK (slot BETWEEN 1 AND 6), cwd TEXT, branch TEXT, launch TEXT, sender TEXT, sent_at INTEGER, thread TEXT, digest TEXT,
  session TEXT, turn TEXT, entered_at INTEGER, claimed_at INTEGER, message TEXT, shutdown TEXT, left_at INTEGER, left_why TEXT, closing TEXT, astray INTEGER)`;
const ROW = `INSERT INTO workers (id, project, run, host, kind, spec, target, title, made_at, state, slot, cwd, branch, launch, sender, sent_at, session, entered_at, claimed_at)
  VALUES ('w1', 'crm', 'r1', 'claude', 'execute', 'tags', '1', 'tags execute 1', 5, 'started', 2, '/trees/tags', 'feat/tags', '{"head":"c0ffee","home":"/home/.claude"}', 'p1', 6,
    'c0ffee12-0000-4000-8000-000000000000', 7, 8)`;
const SAVED: Worker = {
  id: "w1", project: "crm", run: "r1", host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 5, state: "started", slot: 2, cwd: "/trees/tags", branch: "feat/tags",
  launch: { head: "c0ffee", home: "/home/.claude" }, sender: "p1", sentAt: 6, session: "c0ffee12-0000-4000-8000-000000000000", enteredAt: 7, claimedAt: 8,
};

test("a worker that 2.103.0 saved is read as it was", () => {
  using home = hubFolder();
  home.open();
  home.raw((db) => {
    db.run("DROP TABLE workers");
    db.run(TABLE);
    db.run(ROW);
    db.run("PRAGMA user_version = 13");
  });
  expect(crewStore(home.open()).read().workers).toStrictEqual([SAVED]);
});
