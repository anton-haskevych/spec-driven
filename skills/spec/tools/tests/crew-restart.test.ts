import { afterEach, expect, test } from "bun:test";
import { workerSentTo } from "../crew/sent-worker";
import { FIX } from "./lane-world";
import { restartCrew } from "./restart-fixture";

let crew: ReturnType<typeof restartCrew> | undefined;
afterEach(() => { crew?.cleanup(); });
const started = async (options?: Parameters<typeof restartCrew>[0]) => {
  const f = crew = restartCrew(options);
  expect(await f.tick()).toContain("1 launched");
  expect(f.brief()).toContain("phase 1");
  return f;
};

test("a finished phase whose commits are only on the lane is started again to merge it back, and only for that", async () => {
  const f = await started();
  Object.assign(f.git, { head: FIX, own: 2 });
  f.state.done = ["1"];
  f.die();
  const report = await f.tick();
  expect(report).toContain("Ready again: alpha execute 1");
  expect(report).toContain("1 launched");
  expect(f.sent()).toBe(2);
  expect(f.brief()).toContain("Only the merge back is left");
  f.git.merged = true;
  f.die();
  await f.tick();
  expect(f.brief("2")).toContain("phase 2");
  expect(f.sent()).toBe(3);
});

test("a done phase is offered once origin can be read, although its close could not tell and left no row", async () => {
  const f = await started({ spec: "alpha", needs: ["1"] });
  Object.assign(f.git, { head: FIX, own: 2, offline: true });
  f.state.done = ["1"];
  f.die();
  expect(await f.tick()).toContain("cannot tell whether it reached the shared branch");
  expect(f.sent()).toBe(1);
  expect(await f.launch("1", "go")).toContain("cannot tell whether it reached the shared branch");
  f.git.offline = false;
  expect(await f.tick()).toContain("1 launched");
  expect(f.brief()).toContain("Only the merge back is left");
});

test.each(["alpha", undefined])("half-done work without a handoff note goes on in its folder, and the next worker hears about the edits (crew: %p)", async spec => {
  const f = await started({ spec });
  f.state.tasks["1"] = 1;
  Object.assign(f.git, { head: FIX, own: 1, status: " M src/a.ts\0?? new\nname.md\0" });
  f.die();
  expect(await f.tick()).toContain("Ready again: alpha execute 1");
  expect(f.sent()).toBe(2);
  expect(f.brief()).toContain("Unsaved edits from an earlier worker: 2 files (src/a.ts, new?name.md)");
});

test("nothing starts in a folder that cannot be read", async () => {
  const f = await started();
  f.die();
  f.git.code = 128;
  expect(await f.tick()).toContain("cannot be read");
  expect(f.sent()).toBe(1);
  f.git.code = 0;
  await f.tick();
  expect(f.sent()).toBe(2);
});

test("two tries without progress stop the phase, keep others out of its edits, and a targeted launch with a note goes on", async () => {
  const f = await started();
  f.words.dead0002 = "I could not\nfind the file.";
  f.git.status = " M src/a.ts\0";
  f.die();
  expect(await f.tick()).toContain("1 launched");
  f.die();
  const report = await f.tick();
  expect(report).toContain('No progress: alpha execute 1 · 2 tries ended with no new commit or task. Not trying again. Last words: "I could not find the file.". Next: crew launch execute alpha 1 --note');
  expect(report).not.toContain("Ready again");
  expect(f.sent(), "phase 2 of the same lane does not start in those edits").toBe(2);
  expect(await f.launch("2")).toContain("unsaved edits of alpha execute 1");
  expect(await f.launch("1")).toContain("No progress");
  expect(await f.launch("1", "Look in src/b.ts")).toContain("Launched:");
  Object.assign(f.git, { own: 1, head: FIX });
  f.die();
  expect(await f.tick(), "a commit starts the count again").toContain("Ready again");
  expect(f.sent()).toBe(4);
  expect(f.facts()).toHaveLength(3);
});

test("a stray untracked file of landed work does not keep the next phase out, and an edited one does", async () => {
  const f = await started();
  f.state.done = ["1"];
  Object.assign(f.git, { head: FIX, own: 1, merged: true, status: " M src/a.ts\0" });
  f.die();
  expect(await f.tick()).toContain("1 file with unsaved edits of alpha execute 1");
  expect(f.sent()).toBe(1);
  f.git.status = "?? notes.txt\0";
  await f.tick();
  expect(f.sent()).toBe(2);
  expect(f.brief("2")).toContain("notes.txt");
});

test("a crew worker keeps its folder from the launch until its end is proven, claim or not", async () => {
  const f = await started();
  expect(workerSentTo(f.deps, f.common, f.lane)).toBe("a crew worker was sent here");
  expect(workerSentTo(f.deps, f.common, f.lane + "-other")).toBeUndefined();
  f.die();
  f.later();
  expect(workerSentTo(f.deps, f.common, f.lane)).toBeUndefined();
});

test("a worker in a folder that was made again knows that uncommitted edits are gone", async () => {
  const f = await started();
  expect(f.brief()).not.toContain("made again");
  f.state.remade = true;
  f.die();
  await f.tick();
  expect(f.brief()).toContain("This folder was made again from the branch feat/alpha-pr-a. Its commits are here.");
  expect(f.brief()).toContain("Merge origin/feat/alpha-pr-a here before you change anything.");
});
