import { expect, test } from "bun:test";
import { foldersToCheck, type Activity, type FolderToCheck } from "../workspaces/folder-rules";

const NOW = 10_000_000;
const minutes = (count: number) => NOW - count * 60_000;
const read = (path: string, at: number, busy = false): FolderToCheck => ({ path, files: { at, busy } });
const chosen = (folders: FolderToCheck[], activity: [string, Activity][] | "unknown" = [], own = "elsewhere") =>
  [...foldersToCheck(folders, { now: NOW, activity: activity === "unknown" ? undefined : new Map(activity), own })].sort();

test("a folder is read at once when nobody read it at its commit, when work there stopped since, and when the command runs in it", () => {
  const folders = ["at-work", "went-idle", "idle-since", "closed", "own", "quiet"].map((name) => read(name, minutes(0.5), name === "closed"));
  const activity: [string, Activity][] = [["at-work", { busy: true, at: minutes(0.1) }], ["went-idle", { busy: false, at: minutes(0.2) }], ["idle-since", { busy: false, at: minutes(5) }]];
  expect(chosen([...folders, { path: "new" }, { path: "new-too" }, { path: "new-as-well" }], activity, "own")).toEqual(["closed", "new", "new-as-well", "new-too", "own", "went-idle"]);
});

test("the others take turns, whoever waited longest first, also while somebody is at work there", () => {
  const at: [string, Activity][] = ["a", "b", "c"].map((name) => [name, { busy: true, at: minutes(20) }]);
  expect(chosen([read("a", minutes(3), true), read("b", minutes(9), true), read("c", minutes(2), true), read("quiet", minutes(12)), read("fresh", minutes(0.5))], at)).toEqual(["b", "quiet"]);
  expect(chosen([read("fresh", minutes(0.5))])).toEqual([]);
});

test("nobody knows who is at work, or the clock went back: read it", () => {
  expect(chosen([read("a", minutes(0.1)), read("b", minutes(0.1)), read("c", minutes(0.1))], "unknown")).toEqual(["a", "b", "c"]);
  expect(chosen([read("a", minutes(-5))])).toEqual(["a"]);
});
