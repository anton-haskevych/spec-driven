import { expect, test } from "bun:test";
import { knownFolders } from "../../workspaces/folder-store";
import { loadBoardInputs } from "../../board/load";
import { gitAt } from "../../core/git";
import { change } from "../../hub/change";
import type { ObserveBoard } from "../../commands/crew/tick-world";
import { readWaitingFolders } from "../../workspaces/shared-look";
import { valueOf } from "../hub-fixture";
import { manyFolders } from "../many-folders";

const look = (crew: ObserveBoard, spec?: string) => crew({ readNow: "nothing", ...(spec && { spec }) }).then(valueOf);

// Everybody looks at the same moment, then five times more while main moves and a minute goes by. Each crew has an observer
// of its own, because one observer joins its own looks.
async function rounds(crews: number, count: number) {
  using at = manyFolders(count);
  // One crew for the whole board, the others for a spec each.
  const all = Array.from({ length: crews }, (_, n) => ({ crew: at.crew(), spec: [undefined, "alpha", "beta", "gamma"][n % 4] }));
  const first = await at.during(() => Promise.all(all.map(({ crew, spec }) => look(crew, spec))));
  let statuses = 0, history = 0, other = 0;
  for (let round = 0; round < 5; round++) {
    at.later(70);
    at.mainMoves();
    const asked = await at.during(async () => { for (const { crew, spec } of all) await look(crew, spec); });
    statuses += asked.statuses.length;
    history += asked.history;
    other += asked.other;
  }
  return { first: first.statuses.length, statuses, history, perLook: other / (5 * crews) };
}

test("six crews search no more than one, and 300 worktrees make a look no more expensive than 3", async () => {
  const [one, six, small, large] = [await rounds(1, 30), await rounds(6, 30), await rounds(6, 3), await rounds(1, 300)];
  // Each folder and the main one once. Then two folders each time their turn comes, and one question about main.
  expect(one).toMatchObject({ first: 31, statuses: 10, history: 5 });
  expect(six).toMatchObject({ first: 31, statuses: 10, history: 5 });
  expect(small).toMatchObject({ first: 4, statuses: 10, history: 5 });
  expect(large).toMatchObject({ first: 301, statuses: 10, history: 5 });
  expect(large.perLook).toBe(one.perLook);
  expect(six.perLook).toBeLessThanOrEqual(one.perLook);
});

test("commands that end at once share the turns of 15 seconds like crews that stay", async () => {
  using at = manyFolders(30);
  const command = () => at.during(async () => {
    await look(at.crew());
    // Its process is gone, as after every command.
    valueOf(change(at.hub, (db) => (db.run("UPDATE leases SET holder = 'process 999999999'"), { ok: true, value: undefined, events: "bookkeeping" })));
  }).then(({ statuses }) => statuses.length);
  await command();
  at.later(70);
  expect([await command(), await command()]).toEqual([2, 0]);
  at.later(16);
  expect(await command()).toBe(2);
});

test("whoever waits for an answer reads no folder whose turn has come. The look behind it does, one after the other", async () => {
  using at = manyFolders(30);
  await look(at.crew());
  at.later(70);
  at.folders.get("/w/3")!.edits = " M docs/specs/beta/design.md\0";
  const show = () => at.during(async () => valueOf(await loadBoardInputs(at.root, { local: false, readNow: "nothing", onlyShows: true, turnsLater: true, names: ["alpha"] }, at.deps, at.deps.now())));
  expect((await show()).statuses).toEqual([]);
  const git = gitAt(at.root, at.deps.runner);
  const behind = () => at.during(() => readWaitingFolders(git, at.deps.asyncRunner, at.now)).then(({ statuses }) => statuses.length);
  expect([await behind(), await behind()]).toEqual([8, 0]);
  for (let round = 0; round < 3; round++) { at.later(16); await behind(); }
  expect(knownFolders(git).get("/w/3")?.files).toMatchObject({ specs: ["beta"], busy: false });
  expect((await show()).statuses).toEqual([]);
});

test("a look during another one waits for nobody, reads the rest, and both are remembered", async () => {
  using at = manyFolders(3);
  const { promise, resolve } = Promise.withResolvers<void>();
  at.folders.get("/w/0")!.edits = " M docs/specs/alpha/design.md\0";
  await look(at.crew());
  at.later(5);
  for (const name of ["/w/0", "/w/1"]) at.commit(name);
  at.held.set("/w/0", promise);
  const known = () => [...knownFolders(gitAt(at.root, at.deps.runner))].filter(([, { head }]) => head.startsWith("new")).map(([path]) => path).sort();
  const slow = look(at.crew());
  await Bun.sleep(0);
  at.commit("/w/2");
  at.later(1);
  const other = await at.during(() => look(at.crew()));
  expect(other.statuses).toEqual(["/w/2"]);
  expect(known()).toEqual(["/w/2"]);
  resolve();
  const board = await slow;
  expect(known()).toEqual(["/w/0", "/w/1", "/w/2"]);
  expect(board.incomplete).toEqual([]);
});

test("a folder that can't be read is unknown to every crew, tried once a minute, and takes nobody else's turn", async () => {
  using at = manyFolders(4);
  await look(at.crew());
  for (const name of ["/w/0", "/w/1"]) { at.slow.add(name); at.commit(name); }
  const crews = Array.from({ length: 6 }, () => at.crew());
  const seen: string[] = [];
  for (let round = 0; round < 6; round++) {
    at.later(20);
    seen.push(...(await at.during(async () => {
      for (const crew of crews) expect((await look(crew)).incomplete?.map(({ workspace }) => workspace.path)).toEqual(["/w/0", "/w/1"]);
    })).statuses);
  }
  const reads = (name: string) => seen.filter((path) => path === name).length;
  expect([reads("/w/0"), reads("/w/1")]).toEqual([2, 2]);
  expect(reads("/w/2")).toBeGreaterThan(0);
  expect(reads("/w/3")).toBeGreaterThan(0);
  at.slow.clear();
  at.later(60);
  expect((await look(at.crew())).incomplete).toEqual([]);
});

test("the check before a start reads every folder with plain paths, also for a spec that shares its files. A look finds out when a turn comes", async () => {
  using at = manyFolders(3);
  const crew = at.crew();
  const start = () => crew({ after: at.now(), readNow: "all", spec: "alpha" }).then(valueOf);
  await look(crew, "alpha");
  at.later(1);
  at.slow.add("/w/1");
  expect((await look(crew, "alpha")).incomplete).toEqual([]);
  const asked = await at.during(async () => expect((await start()).incomplete).toMatchObject([{ workspace: { path: "/w/1" }, kind: "timeout" }]));
  expect(asked.statuses.sort()).toEqual([at.root, "/w/0", "/w/1", "/w/2"].sort());
  const paths = at.asked.filter((line) => line.includes("untracked-files=all"));
  expect(paths).toHaveLength(4);
  expect(paths.every((line) => line.includes("docs/specs/alpha") && line.includes("docs/specs/beta") && !line.includes("gamma") && !line.includes("*"))).toBeTrue();
  // Its next look knows it from the start, and the next start doesn't ask the memory.
  expect((await look(crew, "alpha")).incomplete).toMatchObject([{ workspace: { path: "/w/1" } }]);
  at.slow.clear();
  expect((await start()).incomplete).toEqual([]);

  at.folders.get("/w/1")!.edits = " M docs/specs/beta/design.md\0";
  for (let minute = 0; minute < 2; minute++) { at.later(60); await look(crew, "alpha"); }
  expect(knownFolders(gitAt(at.root, at.deps.runner)).get("/w/1")?.files?.specs).toEqual(["beta"]);
});

test("--local answers from what is remembered and saves nothing", async () => {
  using at = manyFolders(30);
  await look(at.crew());
  at.later(120);
  const before = at.hub.db.query("SELECT * FROM folders").all();
  const asked = await at.during(async () => valueOf(await loadBoardInputs(at.root, { local: true, readNow: "own" }, at.deps, at.deps.now())));
  expect(asked.statuses).toEqual([at.root]);
  expect(at.hub.db.query("SELECT * FROM folders").all()).toEqual(before);
});
