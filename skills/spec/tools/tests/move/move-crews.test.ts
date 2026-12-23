import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { crewStore } from "../../crew/crew-store";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import type { Judged } from "../../crew/move/settle";
import { moveCrews, type MachinePorts } from "../../crew/move/move-crews";
import { hearNews } from "../../crew/move/news";
import { heardIn } from "../../crew/heard-note";
import { notesOf, questionsOf } from "../../crew/run-notes";
import type { Hub } from "../../hub/open";
import { hubFolder, valueOf } from "../hub-fixture";
import { createTree } from "../tree";
import { claudeRow, closedFile, reservation, runNote, type Note } from "./old-crew-files";

const AT = Date.parse("2026-12-23T10:00:00Z");
const running: Judged = { liveness: { kind: "running" } };

const { renameSync, rmSync, writeFileSync } = fs;

// Two clones with a crew each, both with a worker in slot 1, and the machine's shared files.
function world() {
  const home = hubFolder(), tree = createTree("move-");
  const root = fs.realpathSync(tree.root);
  const clone = (name: string) => join(root, name, ".git");
  const write = (name: string, spec: string) => {
    const row = reservation(clone(name), { launchKey: "k-" + spec, run: `run-${spec}.md`, spec, id: "1", cwd: join(root, "trees", spec), dispatchedAt: "2026-12-23T01:00:00-08:00" });
    const closed = reservation(clone(name), { launchKey: "old-" + spec, run: `run-${spec}.md`, spec, id: "2" });
    const files = { "crew/reservations.json": JSON.stringify({ schemaVersion: 1, workers: [claudeRow(row, `${name.slice(0, 1).repeat(8)}-1`)] }),
      [`crew/run-${spec}.md`]: runNote({ spec, overseer: "o-" + spec, questions: [`- [q1] ${spec} 3 · asked 2026-12-22T09:00:00Z · "Which?"`] }),
      ...Object.fromEntries([closedFile(closed, "12345678-1", { at: "2026-12-23T00:00:00-08:00", ownCommits: 0 })].map(([path, text]) => ["crew/" + path, text])),
      "crew/keep-me.md": "a file of somebody else", "crew-machine.json": "{}", "crew-rows-aa.json": "{}", "claims/x.json": "{}" };
    for (const [path, text] of Object.entries(files)) tree.write(join(name, ".git/spec-board", path), text);
  };
  write("app", "alpha");
  write("site", "beta");
  tree.write("home/crew/crew-members.json", JSON.stringify({ claudeHome: "/home/.claude", repositories: [clone("app"), clone("site"), clone("deleted")] }));
  tree.write("home/crew/crew-members.json.current", "revision");
  tree.write("home/crew/slot-queue.json", "{}");
  const judged = new Map<string, Judged>();
  const open = new Set(["o-alpha", "o-beta"]);
  const ports = (hub: Hub): MachinePorts => ({
    hub, machineFolder: join(root, "home"), judge: async () => judged, isOpen: async (session) => open.has(session), now: () => AT,
    cloneAt: (commonDir) => ({ commonDir, mainDir: join(commonDir, ".."), origin: "git@github.com:org/" + commonDir.split("/").at(-2) }),
    exclusively: async (_, work) => work(),
  });
  const there = (path: string) => fs.existsSync(join(root, path));
  return { home, judged, open, clone, there, ports, root, write: tree.write, [Symbol.dispose]() { home[Symbol.dispose](); tree.cleanup(); } };
}

const keeps = (spec: string, there = "") => `Nobody can tell whether the worker on phase 1 of ${spec} still runs (session ${spec === "alpha" ? "aaaaaaaa" : "ssssssss"}-1), so it keeps its place. Ask the user whether it is over. If it still runs, two sessions may write in one folder. Only on their yes: ${there}crew give-up execute ${spec} 1.`;
const crews = (hub: Hub) => crewStore(hub, () => []).read();

test("the crews of every clone move once, with two workers on slot 1, and their old files are kept", async () => {
  using at = world();
  const hub = at.home.open();
  const move = () => moveCrews(at.ports(hub), at.clone("app"), "every clone");
  expect(valueOf(await move())).toEqual({ lines: [`The crews in ${join(at.root, "site")} are in the hub now. Restart the sessions that are open there.`, keeps("beta", `in ${join(at.root, "site")}, `)] });
  expect(valueOf(hearNews(hub, at.clone("app")))).toEqual(["Moved to the hub. Restart the other open sessions.", keeps("alpha")]);
  const { runs, workers } = crews(hub);
  expect(runs.map(({ spec, commonDir, project }) => [spec, commonDir, project])).toEqual([["alpha", at.clone("app"), "github.com/org/app"], ["beta", at.clone("site"), "github.com/org/site"]]);
  expect(workers.map(({ id, state, slot }) => [id, state, slot]).sort()).toEqual([["k-alpha", "started", 1], ["k-beta", "started", 2], ["old-alpha", "ended", undefined], ["old-beta", "ended", undefined]]);
  expect(valueOf(questionsOf(hub, runs[0]!.id))).toMatchObject([{ number: 1, phase: "3" }]);
  // Asked in another Claude folder, all of them would look ended.
  expect(workers.filter(({ launch }) => launch?.home !== "/home/.claude")).toEqual([]);
  for (const path of ["app/.git/spec-board/crew/reservations.json", "app/.git/spec-board/crew/run-alpha.md", "app/.git/spec-board/crew-machine.json", "app/.git/spec-board/crew-rows-aa.json", "home/crew/crew-members.json", "home/crew/slot-queue.json"])
    expect(at.there(path), path).toBeFalse();
  for (const path of ["app/.git/spec-board/moved-to-hub/crew/run-alpha.md", "app/.git/spec-board/moved-to-hub/crew-machine.json", "app/.git/spec-board/writer-floor.json", "app/.git/spec-board/crew/keep-me.md", "home/moved-to-hub/crew-members.json", "home/crew/crew-members.json.current"])
    expect(at.there(path), path).toBeTrue();

  expect(valueOf(await move())).toEqual({ lines: [] });
  expect(crews(hub).workers).toHaveLength(4);
});

test("an import finds rows in the way and rows twice, and every other row comes in", async () => {
  using at = world();
  const hub = at.home.open(), store = crewStore(hub, () => []), common = at.clone("app");
  // What followed the old crew, and a worker that is known already from a hub that was damaged.
  const now: CrewRun = { id: "new", project: "github.com/org/app", commonDir: common, spec: "alpha", overseer: "o-new", runner: "anton", state: "running", workers: 1, babysitters: 1, startedAt: AT };
  const known: Worker = { id: "old-alpha", project: "github.com/org/app", run: "gone", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 1, state: "ended", leftAt: 2, leftWhy: "as the hub knows it" };
  valueOf(store.change((all) => ({ ok: true, value: { ...all, runs: [now], workers: [known] } })));
  const twice = ["- alpha 4 · tree /trees/a · told", "- alpha 4 · tree /trees/b · told"], line = "- eeeeeeee · alpha execute 5 · 2026-12-20T01:00:00-08:00";
  at.write("app/.git/spec-board/crew/run-alpha.md", runNote({ spec: "alpha", overseer: "o-alpha", stoodDown: twice, launched: [line, line] }));
  expect(valueOf(await moveCrews(at.ports(hub), common, "own clone")).notMoved).toBeUndefined();
  const { runs, workers } = store.read();
  expect(runs.map(({ id, state }) => [id === "new", state])).toEqual([[false, "finished"], [true, "running"]]);
  expect(workers.map(({ target, state, leftWhy }) => [target, state, leftWhy]).sort()).toEqual([["1", "started", undefined], ["2", "ended", "as the hub knows it"],
    ["4", "ended", "offered again"], ["5", "ended", "nobody saw it run when the crews moved to the hub"]]);
});

test("a row the hub refuses is named and left out", async () => {
  using at = world();
  const hub = at.home.open();
  at.home.raw((db) => db.run("CREATE TRIGGER odd BEFORE INSERT ON workers WHEN NEW.id = 'k-alpha' BEGIN SELECT RAISE(ABORT, 'nobody thought of this'); END"));
  valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone"));
  expect(valueOf(hearNews(hub, at.clone("app")))[1]).toBe("Not understood, and kept in spec-board/moved-to-hub: phase 1 of alpha.");
  expect(crews(hub).workers.map(({ id }) => id)).toEqual(["old-alpha"]);
  expect(crews(hub).runs).toHaveLength(1);
});

test("only a crew that started work by itself and whose overseer is still there goes on by itself", async () => {
  using at = world();
  const hub = at.home.open();
  const note = (spec: string, more: Partial<Note> = {}) => at.write(`app/.git/spec-board/crew/run-${spec}.md`, runNote({ spec, overseer: "o-alpha", ...more }));
  note("left-behind", { overseer: "o-gone" });
  note("by-hand", { startsByItself: false });
  note("over", { state: "finished" });
  valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone"));
  expect(Object.fromEntries(crews(hub).runs.map(({ spec, state }) => [spec, state]))).toEqual({ alpha: "running", "left-behind": "paused", "by-hand": "paused", over: "finished" });
});

test("a crew that worked before and comes in paused is named to whoever works there next, however the clone was moved", async () => {
  using at = world();
  const hub = at.home.open();
  at.open.delete("o-alpha");
  at.open.delete("o-beta");
  at.write("app/.git/spec-board/crew/run-by-hand.md", runNote({ spec: "by-hand", overseer: "gone", startsByItself: false }));
  const paused = (spec: string, there = "") => `Paused by the update, because its overseer wasn't open: the crew on ${spec}. ${there}crew overseer --spec ${spec} says how to take it over. When the user wants it to go on: crew resume --spec ${spec}.`;
  // This command works in the other clone, and maybe nobody reads what it says.
  const { lines } = valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
  expect(lines).toContain(paused("beta", `In ${join(at.root, "site")}: `));
  expect(lines.join()).not.toContain("alpha");
  expect(valueOf(hearNews(hub, at.clone("app")))).toEqual(["Moved to the hub. Restart the other open sessions.", paused("alpha"), keeps("alpha")]);
  expect(valueOf(hearNews(hub, at.clone("site")))).toContain(paused("beta"));
  expect(valueOf(hearNews(hub, at.clone("site")))).toEqual([]);
});

test("a clone waits for its running workers, the other one moves, and nobody of an older version starts another one", async () => {
  using at = world();
  const hub = at.home.open();
  at.judged.set("k-beta", running);
  const report = valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
  expect(report.heldUp).toBe(`1 worker of the older version still runs in ${join(at.root, "site")}: phase 1 of beta. New workers start when it is finished.`);
  expect(crews(hub).runs.map(({ spec }) => spec)).toEqual(["alpha"]);
  expect(at.there("site/.git/spec-board/writer-floor.json")).toBeFalse();
  expect(at.there("site/.git/spec-board/crew/reservations.json")).toBeTrue();
  expect(at.there("home/crew/crew-members.json")).toBeFalse();
  // What only looks at its own clone doesn't wait for another one, and a session holds nothing up by itself.
  expect(valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone")).heldUp).toBeUndefined();
  expect(valueOf(await moveCrews({ ...at.ports(hub), self: "ssssssss-1" }, at.clone("site"), "own clone")).heldUp).toBeUndefined();
  expect(crews(hub).workers.find(({ id }) => id === "k-beta")).toMatchObject({ state: "started", slot: 2 });
});

test("a clone that can't be moved is named and holds up nobody elsewhere", async () => {
  using at = world();
  const hub = at.home.open();
  at.write("site/.git/spec-board/crew/run-odd.md/is-a-folder", "");
  const report = valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
  expect(report).toEqual({ lines: [expect.stringContaining(`The crews in ${join(at.root, "site")} can't be moved to the hub yet: `)] });
  expect(valueOf(await moveCrews(at.ports(hub), at.clone("site"), "own clone")).notMoved).toMatchObject({ waits: false, why: expect.stringContaining("can't be moved") });
});

test("an overseer hears about the workers that ended at last, and not again about those closed before", async () => {
  using at = world();
  const hub = at.home.open();
  at.judged.set("k-alpha", { liveness: { kind: "ended", proof: "process-gone" } });
  valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone"));
  const { runs, workers } = crews(hub);
  expect(workers.map(({ state }) => state)).toEqual(["ended", "ended"]);
  expect(heardIn(valueOf(notesOf(hub, runs[0]!.id)).told)?.left).toEqual([`old-alpha@${Date.parse("2026-12-23T00:00:00-08:00")}`]);
});

test("a worker started while the hosts were asked is not lost", async () => {
  using at = world();
  const hub = at.home.open();
  const file = join(at.clone("app"), "spec-board/crew/run-alpha.md");
  const ports = { ...at.ports(hub), judge: async () => { fs.appendFileSync(file, "\n"); return at.judged; } };
  expect(valueOf(await moveCrews(ports, at.clone("app"), "own clone")).heldUp).toContain("changed while they were moved. Run this again");
  expect(at.there("app/.git/spec-board/writer-floor.json")).toBeFalse();
  expect(valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone")).notMoved).toBeUndefined();
});

test("a move that dies at any write goes on with the next command and ends the same", async () => {
  using whole = world();
  const expected = whole.home.open();
  valueOf(await moveCrews(whole.ports(expected), whole.clone("app"), "every clone"));
  const summary = (hub: Hub) => crews(hub).workers.map(({ id, state, slot, launch }) => [id, state, slot, launch?.home]).sort();
  let deaths = 0;
  for (let step = 1; ; step++) {
    using at = world();
    const hub = at.home.open();
    let writes = 0;
    const died = () => { if (++writes >= step) throw Error("the process died"); };
    const active = [
      spyOn(fs, "renameSync").mockImplementation((from, to) => { died(); renameSync(from, to); }),
      spyOn(fs, "rmSync").mockImplementation((path, options) => { died(); rmSync(path, options); }),
      spyOn(fs, "writeFileSync").mockImplementation((path, text) => { died(); writeFileSync(path, text); }),
    ];
    await moveCrews(at.ports(hub), at.clone("app"), "every clone").catch(() => {});
    const dead = writes >= step;
    for (const spy of active) spy.mockRestore();
    if (dead) deaths++;
    valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
    expect(summary(hub), `after dying at write ${step}`).toEqual(summary(expected));
    expect(at.there("app/.git/spec-board/crew-machine.json")).toBeFalse();
    if (!dead) break;
  }
  expect(deaths).toBeGreaterThan(10);
});
