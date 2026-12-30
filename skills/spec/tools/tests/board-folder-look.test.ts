import { afterEach, beforeEach, expect, test } from "bun:test";
import { lookAtFolders, type SeenSession } from "../board/folder-look";
import { startReads } from "../workspaces/shared-look";
import { fakeHistory } from "./fake-history";
import { folderTurns, knownFolders } from "../workspaces/folder-store";
import { gitAt } from "../core/git";
import type { AsyncRunner, RunResult } from "../core/run";
import type { SessionDoc } from "../sessions/session-doc";
import type { Workspace } from "../workspaces/list";
import { hubFolder, valueOf } from "./hub-fixture";
import { sessionDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";

let home: ReturnType<typeof hubFolder>;
const shared = process.env.SPEC_HUB;
beforeEach(() => { home = hubFolder(); process.env.SPEC_HUB = home.root; });
afterEach(() => { process.env.SPEC_HUB = shared; home[Symbol.dispose](); });

// A clone whose folders are only what these say. `asked` holds each command as "folder command".
function clone(names: readonly string[], origin = true) {
  const folders = new Map(names.map((name) => [`/w/${name}`, { head: `${name}-1`, base: "main-1", commits: "", edits: "" }]));
  // Everybody began at the first main, and nobody has a later one.
  const history = fakeHistory(new Map<string, readonly string[]>([["main-1", []], ["main-2", ["main-1"]], ...names.map((name) => [`${name}-1`, ["main-1"]] as [string, string[]])]));
  const asked: string[] = [], slow = new Set<string>();
  let unpushed: RunResult | undefined;
  const asyncRunner: AsyncRunner = { async run(argv, options) {
    const folder = folders.get(options?.cwd ?? "")!;
    const command = argv.find((each) => ["merge-base", "diff", "status"].includes(each))!;
    if (argv.includes("--remotes")) { asked.push("unpushed"); return unpushed ?? { code: 0, stdout: argv.includes("pushed-elsewhere") ? "" : [...folders.values()].filter(({ head }) => head !== "main-1").map(({ head }) => `${head} main-1\n`).join(""), stderr: "" }; }
    if (argv.includes("--parents")) { asked.push("history"); return history.answer(argv)!; }
    asked.push(`${options?.cwd?.slice(3)} ${command}`);
    if (slow.has(asked.at(-1)!)) return { code: 124, stdout: "", stderr: "timed out after 1 ms" };
    const stdout = { "merge-base": folder.base, diff: folder.commits, status: folder.edits }[command]!;
    return { code: 0, stdout, stderr: "" };
  } };
  const git = gitAt("/w/main", stubRunner([
    [["git", "remote", "get-url", "origin"], { code: origin ? 0 : 1, stdout: "https://example.test/o/r.git\n" }],
    [["git", "remote"], { stdout: "origin\n" }],
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: "/w/main/.git\n" }],
  ]));
  let now = 1_000_000_000;
  return {
    git, asyncRunner, folders, asked, slow, failToCount() { unpushed = { code: 128, stdout: "", stderr: "fatal" }; }, later: (minutes: number) => { now += minutes * 60_000; }, now: () => now,
    async look(rest: { sessions?: SeenSession[]; docs?: SessionDoc[]; tips?: string[]; saves?: boolean; main?: string; own?: string } = {}) {
      asked.length = 0;
      const trees = [...folders].map(([path, { head }]): Workspace => ({ path, head, branch: path, detached: false, locked: false, prunable: false, isMain: path === "/w/main" }));
      const { main = "main-1", own, saves = true, ...request } = rest;
      const about = { git, asyncRunner, trees };
      const found = valueOf(await lookAtFolders({ ...about, now: new Date(now), baseSha: main, forceLive: new Set(), thisHost: "laptop", sessions: [], docs: [], tips: [], started: startReads({ ...about, now, saves, ...(own !== undefined && { own, readsOwn: true }) }), ...request }));
      return { ...found, specs: Object.fromEntries(found.scans.map(({ workspace, specs }) => [workspace.path.slice(3), specs])), asked: [...asked].sort() };
    },
  };
}

const FOUR = ["main", "a", "b", "c"];

test("a second look asks Git nothing, and still knows what each folder changed", async () => {
  const at = clone(FOUR);
  at.folders.get("/w/a")!.commits = "docs/specs/billing/design.md\0";
  at.folders.get("/w/b")!.edits = "?? docs/specs/auth/\0 M src/x.ts\0";
  const specs = { main: [], a: ["billing"], b: ["auth"], c: [] };
  const first = await at.look();
  expect(first.specs).toEqual(specs);
  // Main itself has no commits to compare.
  expect(first.asked).toHaveLength(11);
  at.later(0.5);
  expect(await at.look()).toMatchObject({ specs, asked: [], oldestCheck: at.now() - 30_000 });
});

test("a commit, work that stopped and main moving are each looked at in the one folder they concern", async () => {
  const at = clone(FOUR);
  const busy = [{ cwd: "/w/b/src", busy: true, at: 0 }];
  await at.look({ sessions: busy });
  at.later(0.5);
  Object.assign(at.folders.get("/w/a")!, { head: "a-2", commits: "docs/specs/billing/design.md\0" });
  at.folders.get("/w/b")!.edits = " M docs/specs/auth/design.md\0";
  expect(await at.look({ sessions: busy })).toMatchObject({ specs: { a: ["billing"], b: [] }, asked: ["a diff", "a merge-base", "a status"] });
  // Its session closed.
  expect(await at.look()).toMatchObject({ specs: { a: ["billing"], b: ["auth"] }, asked: ["b status"] });
  // None of them has the new commit, so one question is enough.
  expect((await at.look({ main: "main-2" })).asked).toEqual(["history"]);
  expect((await at.look({ main: "main-2" })).asked).toEqual([]);
});

test("one slow folder is unknown, never clean, and the others are answered and remembered", async () => {
  const at = clone(FOUR);
  at.folders.get("/w/c")!.commits = "docs/specs/auth/design.md\0";
  at.slow.add("c status");
  const unknown = { incomplete: [{ workspace: { path: "/w/c" }, kind: "timeout" }], counts: { unreadable: 1 } };
  expect(await at.look()).toMatchObject({ ...unknown, specs: { main: [], a: [], b: [] } });
  expect(await at.look()).toMatchObject({ ...unknown, asked: [] });
  at.slow.clear();
  at.later(1);
  expect(await at.look()).toMatchObject({ incomplete: [], specs: { c: ["auth"] }, asked: expect.arrayContaining(["c diff", "c merge-base", "c status"]) });
});

test("without a hub every folder is read each time", async () => {
  const at = clone(["main", "a"], false);
  await at.look();
  expect((await at.look()).asked).toHaveLength(5);
});

test("a look that saves nothing answers from what others found and takes nobody's turn", async () => {
  const at = clone(FOUR);
  at.folders.get("/w/b")!.edits = " M docs/specs/auth/design.md\0";
  await at.look();
  at.later(2);
  expect(await at.look({ saves: false, main: "main-2" })).toMatchObject({ specs: { b: ["auth"] }, asked: ["history"] });
  expect((await at.look({ main: "main-2" })).asked).toEqual(["history"]);
});

test("an edit in the folder the command runs in shows at once", async () => {
  const at = clone(FOUR);
  await at.look({ own: "/w/a" });
  at.folders.get("/w/a")!.edits = " M docs/specs/auth/progress.md\0";
  expect(await at.look({ own: "/w/a" })).toMatchObject({ specs: { a: ["auth"] }, asked: ["a status"] });
});

test("a new commit in the folder the command runs in shows at once, also while somebody else reads it. Another folder's waits", async () => {
  const at = clone(FOUR);
  await at.look();
  at.later(0.5);
  for (const name of ["a", "b"]) Object.assign(at.folders.get(`/w/${name}`)!, { head: `${name}-2`, commits: "docs/specs/billing/design.md\0" });
  const reader = folderTurns(at.git, at.now());
  expect(reader.take(["/w/a"]).size).toBe(1);
  expect(await at.look({ own: "/w/a" })).toMatchObject({ specs: { a: ["billing"], b: [] }, asked: ["a diff", "a merge-base", "a status"] });
  reader.giveBack();
  // A crew works with it, so it doesn't wait.
  expect(await at.look()).toMatchObject({ specs: { b: ["billing"] }, asked: ["b diff", "b merge-base", "b status"] });
  // Whoever saves nothing has nobody behind it.
  Object.assign(at.folders.get("/w/c")!, { head: "c-2", commits: "docs/specs/auth/design.md\0" });
  expect(await at.look({ own: "/w/a", saves: false })).toMatchObject({ specs: { c: ["auth"] } });
});

const doc = (tree: string, rest: Partial<SessionDoc> = {}) => sessionDoc({ host: "laptop", tree, ahead: 3, edited: 5, lastWriteAt: new Date(0).toISOString(), ...rest });

test("a folder with reported work is counted without reading it again for that", async () => {
  const at = clone(["main", "a"]);
  at.folders.get("/w/a")!.edits = " M x.ts\0?? y/\0";
  const docs = [doc("a")];
  await at.look({ docs });
  expect(await at.look({ docs })).toMatchObject({ asked: ["unpushed"], sessionDocs: [{ ahead: 1, edited: 2 }] });
  at.later(2);
  at.folders.get("/w/a")!.edits = " M x.ts\0";
  expect((await at.look({ docs, own: "/w/a" })).sessionDocs).toMatchObject([{ edited: 1 }]);
});

test("a document written after its folder was read keeps its own count while the session is at work", async () => {
  const at = clone(["main", "a"]);
  await at.look();
  at.later(0.5);
  const docs = [doc("a", { lastWriteAt: new Date(at.now() - 10_000).toISOString() })];
  const busy = [{ cwd: "/w/a", busy: true, at: 0 }];
  expect(await at.look({ docs, sessions: busy })).toMatchObject({ asked: ["unpushed"], sessionDocs: [{ ahead: 1, edited: 5 }] });
  // No session here says so, so the document is all that shows somebody worked there.
  expect(await at.look({ docs })).toMatchObject({ asked: ["a status", "unpushed"], sessionDocs: [{ ahead: 1, edited: 0 }] });
});

test("a session's folder is counted as it is now, also when main has all its commits", async () => {
  const at = clone(["main", "a", "b"]);
  Object.assign(at.folders.get("/w/a")!, { base: "a-1", edits: " M x.ts\0?? y/\0" });
  await at.look();
  const docs = [doc("a"), doc("b", { ahead: 0, edited: 0 }), doc("a", { host: "desktop" }), doc("gone")];
  const [here, ...others] = (await at.look({ docs })).sessionDocs;
  expect(here).toMatchObject({ ahead: 1, edited: 2 });
  expect(others).toEqual(docs.slice(1));
  // Another clone pushed it, or the push got no answer: a round saw the commit.
  expect((await at.look({ docs, tips: ["pushed-elsewhere"] })).sessionDocs[0]).toMatchObject({ ahead: 0 });
  // However many folders reported work, it is one question. Without an answer nobody is told that all is safe.
  const both = [doc("a"), doc("b")];
  expect(await at.look({ docs: both })).toMatchObject({ asked: ["unpushed"], sessionDocs: [{ ahead: 1 }, { ahead: 1 }] });
  at.failToCount();
  expect((await at.look({ docs: both })).sessionDocs.map(({ ahead }) => ahead)).toEqual([undefined, undefined]);
});

test("a look whose turn ended before it finished cannot overwrite a newer head, forget edits or recreate a removed folder", async () => {
  const at = clone(FOUR);
  const paused = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const run = at.asyncRunner.run;
  at.asyncRunner.run = async (args, options) => {
    if (options?.cwd === "/w/b" && args.includes("status")) {
      at.asyncRunner.run = run;
      paused.resolve();
      await resume.promise;
      return { code: 124, stdout: "", stderr: "timed out after 1 ms" };
    }
    return run(args, options);
  };
  const older = at.look();
  await paused.promise;
  at.later(0.6);
  at.folders.get("/w/a")!.head = "a-2";
  at.folders.get("/w/b")!.edits = " M docs/specs/auth/design.md\0";
  await at.look();
  at.folders.delete("/w/c");
  await at.look();
  resume.resolve();
  await older;
  const known = knownFolders(at.git);
  expect(known.get("/w/a")?.head).toBe("a-2");
  expect(known.get("/w/b")?.files?.specs).toEqual(["auth"]);
  // What the older look knew of a folder that is gone can come back until the next look.
  await at.look();
  expect(knownFolders(at.git).has("/w/c")).toBeFalse();
});

test("a failed refresh retains existing edits until the worktree leaves the list", async () => {
  const at = clone(FOUR);
  at.folders.get("/w/b")!.edits = " M docs/specs/auth/design.md\0";
  await at.look();
  at.later(2);
  at.slow.add("b status");
  expect(await at.look({ own: "/w/b" })).toMatchObject({ specs: { b: ["auth"] }, incomplete: [{ workspace: { path: "/w/b" }, specs: ["auth"] }] });
  expect(knownFolders(at.git).get("/w/b")?.files?.specs).toEqual(["auth"]);
  at.folders.delete("/w/b");
  await at.look();
  expect(knownFolders(at.git).has("/w/b")).toBeFalse();
});
