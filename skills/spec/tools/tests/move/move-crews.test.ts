import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { crewStore } from "../../crew/crew-store";
import type { Judged } from "../../crew/move/settle";
import { moveCrews, type MachinePorts } from "../../crew/move/move-crews";
import { questionsOf } from "../../crew/run-notes";
import type { Hub } from "../../hub/open";
import { hubFolder, valueOf } from "../hub-fixture";
import { createTree } from "../tree";
import { claudeRow, closedFile, reservation, runNote } from "./old-crew-files";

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
  const ports = (hub: Hub): MachinePorts => ({
    hub, machineFolder: join(root, "home"), judge: async () => judged, now: () => AT,
    cloneAt: (commonDir) => ({ commonDir, mainDir: join(commonDir, ".."), origin: "git@github.com:org/" + commonDir.split("/").at(-2) }),
    exclusively: async (_, work) => work(),
  });
  const there = (path: string) => fs.existsSync(join(root, path));
  return { home, judged, clone, there, ports, root, [Symbol.dispose]() { home[Symbol.dispose](); tree.cleanup(); } };
}

const crews = (hub: Hub) => crewStore(hub, () => []).read();

test("the crews of every clone move once, with two workers on slot 1, and their old files are kept", async () => {
  using at = world();
  const hub = at.home.open();
  const move = () => moveCrews(at.ports(hub), at.clone("app"), "every clone");
  expect(valueOf(await move())).toEqual({ lines: ["Moved to the hub. Restart the other open sessions.", "Moved to the hub. Restart the other open sessions."] });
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

test("a clone waits for its running workers, the other one moves, and nobody of an older version starts another one", async () => {
  using at = world();
  const hub = at.home.open();
  at.judged.set("k-beta", running);
  const report = valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
  expect(report.heldUp).toBe(`1 worker of the older version still runs in ${join(at.root, "site")}: phase 1 of beta. New workers start when they are finished.`);
  expect(crews(hub).runs.map(({ spec }) => spec)).toEqual(["alpha"]);
  expect(at.there("site/.git/spec-board/writer-floor.json")).toBeFalse();
  expect(at.there("site/.git/spec-board/crew/reservations.json")).toBeTrue();
  expect(at.there("home/crew/crew-members.json")).toBeFalse();
  // What only looks at its own clone doesn't wait for another one, and a session holds nothing up by itself.
  expect(valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone")).heldUp).toBeUndefined();
  expect(valueOf(await moveCrews({ ...at.ports(hub), self: "ssssssss-1" }, at.clone("site"), "own clone")).heldUp).toBeUndefined();
  expect(crews(hub).workers.find(({ id }) => id === "k-beta")).toMatchObject({ state: "started", slot: 2 });
});

test("a worker started while the hosts were asked is not lost", async () => {
  using at = world();
  const hub = at.home.open();
  const file = join(at.clone("app"), "spec-board/crew/run-alpha.md");
  const ports = { ...at.ports(hub), judge: async () => { fs.appendFileSync(file, "\n"); return at.judged; } };
  expect(valueOf(await moveCrews(ports, at.clone("app"), "own clone")).heldUp).toContain("changed while they were moved. Run this again");
  expect(at.there("app/.git/spec-board/writer-floor.json")).toBeFalse();
  expect(valueOf(await moveCrews(at.ports(hub), at.clone("app"), "own clone")).lines).not.toBeEmpty();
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
    const died = () => { if (++writes === step) throw Error("the process died"); };
    const active = [
      spyOn(fs, "renameSync").mockImplementation((from, to) => { died(); renameSync(from, to); }),
      spyOn(fs, "rmSync").mockImplementation((path, options) => { died(); rmSync(path, options); }),
      spyOn(fs, "writeFileSync").mockImplementation((path, text) => { died(); writeFileSync(path, text); }),
    ];
    const dead = await moveCrews(at.ports(hub), at.clone("app"), "every clone").then(() => false, () => true);
    for (const spy of active) spy.mockRestore();
    if (dead) deaths++;
    valueOf(await moveCrews(at.ports(hub), at.clone("app"), "every clone"));
    expect(summary(hub), `after dying at write ${step}`).toEqual(summary(expected));
    expect(at.there("app/.git/spec-board/crew-machine.json")).toBeFalse();
    if (!dead) break;
  }
  expect(deaths).toBeGreaterThan(10);
});
