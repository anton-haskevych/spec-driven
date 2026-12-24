import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { keptForPerson } from "../commands/crew/release-left";
import { gitAt } from "../core/git";
import { keepFolder } from "../trees/folder-turn";
import { hearKept, keptFolders, noteKept } from "../workspaces/kept-folders";
import type { Stays } from "../workspaces/stays";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const HOUR = 60 * 60_000;
let tree: Tree, crew: CrewInHub | undefined;
beforeEach(() => { tree = createTree("kept-folders-"); for (const name of ["a", "b"]) tree.write(name + "/x", ""); });
afterEach(() => { crew?.cleanup(); crew = undefined; tree.cleanup(); });

const git = () => gitAt(tree.root, gitStub({ commonDir: join(tree.root, ".git") }));
const holds = (...names: string[]): Stays => ({ why: "only-copies", names });
const note = (name: string, stays: Stays | undefined, hour: number, branch = "feat/" + name) =>
  noteKept(git(), [{ path: join(tree.root, name), branch, ...(stays && { stays }) }], { now: hour * HOUR });
const heard = (hour: number) => hearKept(git(), hour * HOUR);

test("a folder is told once with what is in it, and again only for something new", () => {
  note("a", holds(".env.local", "notes/"), 0);
  expect(heard(0)).toEqual([`The finished folder ${tree.root}/a stays: it holds what is nowhere else: .env.local, notes/. Tell the user, and delete nothing of it unless they say so.`]);
  note("a", holds("notes/"), 24);
  expect(heard(24)).toEqual([]);
  note("a", holds("dev.sqlite", "notes/"), 48);
  expect(heard(48)).toEqual([expect.stringContaining("dev.sqlite")]);
  expect(heard(49)).toEqual([]);
  // The path is given to another branch later.
  note("a", holds("notes/"), 50, "feat/next");
  expect(heard(50)).toHaveLength(1);
});

test("several come in one line, and a program is told when it still runs a day later", () => {
  note("a", { why: "in-use", names: ["node"] }, 0);
  note("b", holds("b.db"), 0);
  expect(heard(1)).toEqual([expect.stringMatching(/\/b stays/)]);
  note("a", { why: "unread", names: ["Git took too long"] }, 12);
  note("a", { why: "in-use", names: ["node"] }, 25);
  expect(heard(25)).toEqual([expect.stringContaining("a program still runs there: node")]);
  note("a", holds("a.db"), 26);
  note("b", holds("c.db"), 26);
  expect(heard(26)).toEqual([expect.stringMatching(/^2 finished folders stay: .*a\.db\), .*c\.db/)]);
});

test("nobody hears of one that went, was emptied or has somebody in it again", () => {
  for (const name of ["a", "b"]) note(name, holds("x"), 0);
  rmSync(join(tree.root, "a"), { recursive: true });
  note("b", undefined, 1);
  expect(heard(1)).toEqual([]);
  note("b", holds("x"), 2);
  expect(keepFolder(join(tree.root, "b"))).toBeUndefined();
  expect(heard(2)).toEqual([]);
  expect(keptFolders(git())).toEqual([]);
});

test("a background tick and a crew's worker leave it for the overseer, who reads it once", async () => {
  const f = crew = await crewInHub();
  noteKept(gitAt(f.root, f.deps.runner), [{ path: f.lane, stays: holds("dev.sqlite") }]);
  await f.pass();
  const session = f.workers()[0]!.session!;
  expect(keptForPerson(f.root, { crews: f.crews, deps: f.session(session).deps })).toEqual([]);
  expect(await f.tick()).toContain(`The finished folder ${f.lane} stays: it holds what is nowhere else: dev.sqlite.`);
  expect(await f.tick()).not.toContain("finished folder");
  expect(keptForPerson(f.root, { crews: f.crews, deps: f.deps })).toEqual([]);
});
