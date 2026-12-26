import { expect, test } from "bun:test";
import * as fs from "node:fs";
import { hostname } from "node:os";
import { legacyClaudeRef } from "../../sessions/own";
import { phaseDoc, task } from "../record-factories";
import { join } from "node:path";
import type { Hub } from "../../hub/open";
import { leftInFiles } from "../../old-files/claims-and-changes";
import { displacedChanges } from "../../record/displaced";
import { valueOf } from "../hub-fixture";
import { addTask, MOVED, oldClaim, QUEUED, SESSION, world } from "./legacy-world";

const minWriter = (hub: Hub) => hub.db.query("SELECT value FROM meta WHERE key = 'min_writer'").get();

const tick = { spec: "tags", phase: "1", task: "1.1", text: "Do the thing", evidence: `${"a".repeat(40)} on origin/feat/tags`, at: "2026-12-23T01:00:00.000Z", session: SESSION, tree: "/trees/tags", unpushed: true };

test("historical proof precedes inference and only the missing session-only tick is sent", async () => {
  using at = world();
  at.queue(1, "tick", tick);
  at.queue(2, "tick", { ...tick, task: "1.2" });
  const first = task({ done: true, evidence: tick.evidence, doneAt: tick.at, doneBy: SESSION, doneIn: tick.tree });
  at.published(phaseDoc({ title: "Colors", tasks: [first, ...["1.2", "1.3", "1.4"].map((id) => task({ id }))] }));
  await at.move();
  expect(at.waiting().map(({ args }) => args)).toEqual([{ ...tick, task: "1.2" }]);
  expect(at.news().join(" ")).toContain("on the board already");
  const marker = at.waiting()[0]!.marker;
  await at.send();
  expect(at.brought).toEqual([marker]);
  expect(at.waiting()).toEqual([]);
  expect(at.phase()).toMatchObject({ tasks: [first, { ...first, id: "1.2" }, { done: false }, { done: false }] });
  expect(at.phase()).not.toHaveProperty("tasks.1.unpushed");
  expect(at.phase()).not.toHaveProperty("tasks.1.doneBySession");
});

test("explicitly malformed old writers stay in their files while a tree-only tick goes through", async () => {
  using at = world();
  const actor = { ref: legacyClaudeRef(SESSION), host: hostname() };
  const bad = [{ actor: null }, { actor: { ...actor, extra: 1 } }, { actor: { ...actor, host: "elsewhere" } },
    { actor, session: "someone" }, { session: null }, { session: " " }, { session: "other" }, { host: "elsewhere" }];
  for (const [index, more] of bad.entries()) at.queue(index + 1, "tick", tick, more);
  const { session: _session, ...anonymous } = tick;
  at.queue(20, "tick", anonymous, { session: undefined });
  const qualified = { ...tick, task: "1.2", actor };
  at.queue(21, "tick", qualified, { actor });
  await at.move();
  expect(at.waiting().map(({ args, actor }) => [args, actor])).toEqual([[anonymous, undefined], [qualified, actor]]);
  expect(at.news().join(" ")).toContain("writer");
  expect(at.files().filter((path) => path.startsWith("moved-to-hub/outbox/"))).toHaveLength(bad.length + 2);
  await at.send();
  expect(at.phase()).toMatchObject({ tasks: [{ done: true, doneIn: tick.tree }, { doneBySession: actor }, {}, {}] });
  expect(at.phase()).not.toHaveProperty("tasks.0.doneBy");
});

test("what the older version still had to send is sent in its order, and what can't be is named and kept", async () => {
  using at = world();
  at.queue(2, "tick", tick);
  at.queue(10, "task", addTask("Written offline"));
  at.queue(3, "set", { spec: "tags", phase: "1", fields: { title: "Names" } }, { refused: "record: this plugin is older than the board's layout; update it" });
  at.queue(4, "set", { spec: "tags", phase: "1", fields: { title: "Late" } }, { refused: "a release is under way", waits: true });
  at.queue(5, "set", { spec: "tags", phase: "9", fields: { title: "No" } }, { refused: "no phase 9 in tags" });
  at.write("outbox/8.json", "{ half");
  at.write("outbox/flush.lock/pid", "1");
  expect(await at.move()).toEqual([]);
  expect(at.waiting().map(({ command, args, actor, commonDir, madeAt }) => [command, args, actor?.ref.id, commonDir, madeAt])).toEqual([
    ["tick", tick], ["set", { spec: "tags", phase: "1", fields: { title: "Names" } }], ["set", { spec: "tags", phase: "1", fields: { title: "Late" } }], ["task", addTask("Written offline")],
  ].map((each) => [...each, SESSION, at.clone("app"), QUEUED]));
  expect(at.news()).toEqual([MOVED, "4 board changes of the older version are sent now.",
    "Not sent, and kept in spec-board/moved-to-hub/outbox: set on tags phase 9 (title No) (it was refused: no phase 9 in tags), outbox/8.json (it can't be read)."]);
  expect(at.files().filter((name) => !name.startsWith("moved-to-hub"))).toEqual([]);
  expect(at.files()).toContain("moved-to-hub/outbox/10.json");
  expect(minWriter(at.hub)).toEqual({ value: "2" });

  expect(await at.move()).toEqual([]);
  expect(at.waiting()).toHaveLength(4);
  expect(at.news()).toEqual([]);
});

const split = { spec: "tags", id: "1", titles: ["Rest"], items: [[2]] };
const ask = { spec: "tags", phase: "1", question: "Which blue?", at: "2026-12-23T01:00:00Z", by: "anton" };

test("a change that landed before its answer got lost is not made again, whatever happened to it since", async () => {
  using at = world();
  const landed: [string, object][] = [["task", addTask("Landed")], ["add", { spec: "tags", title: "Fonts", edges: {}, tasks: ["x"] }], ["split", split], ["ask", ask],
    ["set", { spec: "tags", phase: "1", fields: { title: "Hues" } }]];
  for (const [index, [command, args]] of landed.entries()) {
    at.queue(index + 1, command, args, command === "split" ? { refused: "Phase 1 is done" } : {});
    at.land(command, args);
  }
  at.land("task", { spec: "tags", action: "edit", phase: "1", task: "1.5", text: "Reworded by Taras" });
  at.land("set", { spec: "tags", phase: "1", fields: { title: "Taras' title" } });
  at.land("answer", { spec: "tags", id: "q1", text: "navy", by: "taras", at: "2026-12-23T02:00:00Z" });
  await at.move();
  expect(at.waiting()).toEqual([]);
  expect(at.news()).toEqual([MOVED, "5 board changes of the older version were on the board already."]);
});

test("a clear of a note that landed is done with, and one that never did spares the note that is there now", async () => {
  for (const hasLanded of [true, false]) {
    using at = world();
    const note = { spec: "tags", phase: "1", at: "2026-12-23T00:30:00Z", by: "s1", note: "Before" }, clear = { spec: "tags", phase: "1", at: "2026-12-23T01:00:00Z", by: SESSION };
    at.land("note", note);
    at.queue(1, "note", clear);
    if (hasLanded) at.land("note", clear);
    at.land("note", { ...note, at: "2026-12-23T01:00:00Z", by: "s2", note: "The successor's" });
    await at.move();
    await at.send();
    expect([at.waiting(), valueOf(displacedChanges(at.hub, at.project)).map(({ args }) => JSON.parse(args))]).toEqual([[], hasLanded ? [] : [clear]]);
    expect(at.phase()).toMatchObject({ handoff: { by: "s2", note: "The successor's" } });
  }
});

test("a change is recognized when others changed the same documents between its making and its landing", async () => {
  using at = world();
  const phase = { spec: "tags", title: "Fonts", edges: {}, tasks: ["x"] };
  at.queue(1, "task", addTask("Mine"));
  at.queue(2, "add", phase);
  at.queue(3, "ask", ask);
  at.land("task", addTask("Taras' task"));
  at.land("add", { ...phase, title: "Taras' phase" });
  at.land("ask", { ...ask, phase: "2", question: "Taras' question?" });
  at.land("task", addTask("Mine"));
  at.land("add", phase);
  at.land("ask", ask);
  await at.move();
  expect(at.waiting()).toEqual([]);
});

test("a change that only looks like one on the board is still sent", async () => {
  using at = world();
  at.land("card", { action: "tag-set", name: "colors", fields: { kind: "theme" } }, QUEUED / 1000 - 90);
  at.land("task", addTask("Same words"), QUEUED / 1000 - 60);
  at.land("task", addTask("Twice on purpose"));
  at.queue(1, "task", addTask("Same words"));
  at.queue(2, "task", addTask("Twice on purpose"));
  at.queue(3, "task", addTask("Twice on purpose"));
  // On the board as it was, these two would change nothing.
  at.queue(4, "task", { spec: "tags", action: "drop", phase: "1", task: "1.9" });
  at.queue(5, "card", { action: "tag-set", name: "colors", fields: { kind: "theme" } });
  await at.move();
  expect(at.waiting().map(({ args }) => args)).toEqual([addTask("Same words"), addTask("Twice on purpose"), { spec: "tags", action: "drop", phase: "1", task: "1.9" }, { action: "tag-set", name: "colors", fields: { kind: "theme" } }]);
});

test("without an answer from the remote everything stays in files and is said so. Later it goes before what was changed meanwhile", async () => {
  using at = world();
  at.setAway("could not resolve host");
  at.queue(1, "task", addTask("Old one"));
  at.queue(2, "task", addTask("Old two"));
  at.write("claims/tags#2.json", oldClaim("tags", "2"));
  const before = at.files();
  expect(await at.move()).toEqual(["2 board changes and 1 claim of the older version stay in files here, because the remote didn't answer (could not resolve host). The next command that changes something asks again."]);
  expect([at.files(), at.waiting(), at.news()]).toEqual([before, [], []]);

  at.save("task", addTask("New"));
  at.setAway();
  expect(await at.move()).toEqual([]);
  expect(at.waiting().map(({ args }) => args)).toEqual([addTask("Old one"), addTask("Old two"), addTask("New")]);
});

const retitle = (title: string) => ({ spec: "tags", phase: "1", fields: { title } });

test("the sender lets nothing go before what an older version left in files, so the newer title stays", async () => {
  using at = world();
  at.setAway("could not resolve host");
  at.queue(1, "set", retitle("Older title"));
  await at.move();
  at.save("set", retitle("Newer title"));
  // A failed read is not repeated for a minute. Meanwhile the board itself can be reached again.
  expect(await at.send()).toEqual({ kind: "blocked", reason: expect.stringContaining("the remote didn't answer (could not resolve host)") });
  expect(at.phase()).toMatchObject({ title: "Colors" });
  at.setAway();
  expect(await at.send()).toEqual({ kind: "sent", count: 2 });
  expect(at.phase()).toMatchObject({ title: "Newer title" });
  expect([at.waiting(), at.news()]).toEqual([[], [MOVED, "1 board change of the older version is sent now."]]);
});

test("a file that can't be read is named with what to do, to whoever asks, and once it can be read everything goes in order", async () => {
  using at = world();
  at.queue(1, "set", retitle("Older title"));
  const locked = join(at.clone("app"), "spec-board/outbox/2.json");
  at.queue(2, "task", addTask("Old"));
  fs.chmodSync(locked, 0o000);
  const named = `${locked} can't be read (EACCES). Make it readable, or move it to another folder when nothing in it matters`;
  expect(await at.move()).toEqual([expect.stringContaining(named)]);
  expect(leftInFiles(() => ({ ok: true, value: { ...at.home.open(), close() {} } }), at.clone("app"))).toContain(named);
  at.save("set", retitle("Newer title"));
  expect(await at.send()).toEqual({ kind: "blocked", reason: expect.stringContaining(named) });
  expect([at.waiting().map(({ problem }) => problem), at.asked]).toEqual([[expect.stringContaining(named)], []]);
  fs.chmodSync(locked, 0o644);
  expect(await at.send()).toEqual({ kind: "sent", count: 3 });
  expect(at.phase()).toMatchObject({ title: "Newer title" });
});

test("an old change costs as little on a board that moved on a lot as on a quiet one", async () => {
  const readFor = async (commits: number) => {
    using at = world();
    for (let i = 0; i < commits; i++) at.land("card", { action: "tag-set", name: `tag-${i}`, fields: { kind: "theme" } });
    at.queue(1, "task", addTask("Never landed"));
    await at.move();
    expect(at.waiting()).toHaveLength(1);
    return at.read;
  };
  const quiet = await readFor(1);
  expect(quiet.length).toBeLessThan(5);
  expect(await readFor(60)).toEqual(quiet);
});

test("commands that start together bring everything in once and say nothing wrong", async () => {
  using at = world();
  at.queue(1, "task", addTask("Once"));
  expect(await Promise.all([at.move(), at.move(), at.move()])).toEqual([[], [], []]);
  expect([at.waiting().length, at.asked.length]).toEqual([1, 1]);
});
