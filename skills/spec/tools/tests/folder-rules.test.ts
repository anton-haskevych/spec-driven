import { expect, test } from "bun:test";
import { foldersToCheck, type Activity, type FolderToCheck } from "../workspaces/folder-rules";

const NOW = 10_000_000;
const minutes = (count: number) => NOW - count * 60_000;
const read = (path: string, at: number, busy = false): FolderToCheck => ({ path, files: { at, busy } });
const chosen = (folders: FolderToCheck[], activity: [string, Activity][] | "unknown" = [], always: string[] = []) =>
  [...foldersToCheck(folders, { now: NOW, activity: activity === "unknown" ? undefined : new Map(activity), always: new Set(always) })].sort();

test("a folder is read again when something may have happened there", () => {
  const folders = ["at-work", "went-idle", "idle-since", "was-busy", "asked", "quiet"].map((name) => read(name, minutes(0.5), name === "was-busy"));
  const activity: [string, Activity][] = [["at-work", { busy: true, at: minutes(60) }], ["went-idle", { busy: false, at: minutes(0.2) }], ["idle-since", { busy: false, at: minutes(5) }]];
  expect(chosen([...folders, { path: "new" }], activity, ["asked"])).toEqual(["asked", "at-work", "new", "was-busy", "went-idle"]);
});

test("of the quiet folders each look takes the two nobody read for longest, and none that was read within a minute", () => {
  expect(chosen([read("a", minutes(3)), read("b", minutes(9)), read("c", minutes(5)), read("d", minutes(0.5))])).toEqual(["b", "c"]);
  expect(chosen([read("d", minutes(0.5))])).toEqual([]);
});

test("nobody knows who is at work, or the clock went back: read it", () => {
  expect(chosen([read("a", minutes(0.1))], "unknown")).toEqual(["a"]);
  expect(chosen([read("a", minutes(-5))])).toEqual(["a"]);
});
