import { expect, test } from "bun:test";
import { bookkeeping, change } from "../hub/change";
import { event, hubFolder, valueOf } from "./hub-fixture";

const addProject = "INSERT INTO projects (id) VALUES ('p')";
const unsent = { project: "p", commonDir: "/p/.git", kind: "tick", args: { task: "3.2" }, actor: "anton", marker: "m1" };

function counts(home: ReturnType<typeof hubFolder>) {
  return home.raw((db) => db.query("SELECT (SELECT count(*) FROM projects) AS projects, (SELECT count(*) FROM events) AS events, (SELECT count(*) FROM unsent) AS unsent").get());
}

test("a change saves its state, event and unsent row together, or nothing", () => {
  using home = hubFolder();
  const hub = home.open();
  const undone = [
    () => change(hub, (db) => { db.run(addProject); return { ok: false, reason: "Slot 3 is taken." }; }),
    () => change(hub, (db) => { db.run(addProject); return { ok: true, value: 0, events: [] }; }),
    () => change(hub, () => ({ ok: true, value: 0, events: [], unsent: [unsent] })),
    () => change(hub, (db) => { db.run(addProject); throw Error("bug"); }),
    // @ts-expect-error an edit that waits would hold up every other writer
    () => change(hub, async (db) => { db.run(addProject); return { ok: true, value: 0, events: [event("x")] }; }),
  ];
  expect(undone[0]!()).toEqual({ ok: false, reason: "Slot 3 is taken." });
  expect(undone[1]!).toThrow("needs an event");
  expect(undone[2]!).toThrow("needs an event");
  expect(undone[3]!).toThrow("bug");
  expect(undone[4]!).toThrow("synchronous");
  expect(counts(home)).toEqual({ projects: 0, events: 0, unsent: 0 });

  expect(change(hub, (db) => { db.run(addProject); return { ok: true, value: "saved", events: [event("x")], unsent: [unsent] }; })).toEqual({ ok: true, value: "saved" });
  expect(counts(home)).toEqual({ projects: 1, events: 1, unsent: 1 });
  expect(home.raw((db) => db.query("SELECT args, actor FROM unsent").get())).toEqual({ args: '{"task":"3.2"}', actor: "anton" });
});

test("a retry that finds nothing left to do needs no event", () => {
  using home = hubFolder();
  expect(change(home.open(), () => ({ ok: true, value: "already", events: [] }))).toEqual({ ok: true, value: "already" });
});

test("clones of one project share its row, and a clone whose origin changed moves", () => {
  using home = hubFolder();
  const hub = home.open();
  const [one, two] = ["git@github.com:Org/app.git", "https://github.com/org/app"].map((origin, i) =>
    valueOf(bookkeeping.rememberClone(hub, { commonDir: `/c${i}/.git`, mainDir: `/c${i}`, origin })));
  expect(two).toBe(one!);
  expect(counts(home)).toEqual({ projects: 1, events: 0, unsent: 0 });
  const moved = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/c1/.git", mainDir: "/c1", origin: "git@github.com:org/fork.git" }));
  expect(home.raw((db) => db.query("SELECT project FROM clones ORDER BY common_dir").all())).toEqual([{ project: one }, { project: moved }]);
});
