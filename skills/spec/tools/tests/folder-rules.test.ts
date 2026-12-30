import { expect, test } from "bun:test";
import { changedSince, waitingLongest, type Activity, type FolderToCheck } from "../workspaces/folder-rules";

const NOW = 10_000_000;
const minutes = (count: number) => NOW - count * 60_000;
const read = (path: string, at: number, busy = false): FolderToCheck => ({ path, files: { at, busy } });
const changed = (folders: FolderToCheck[], activity: [string, Activity][] | "unknown" = []) =>
  [...changedSince(folders, NOW, activity === "unknown" ? undefined : new Map(activity))].sort();

test("a folder is read at once when nobody read it at its commit, and when work there stopped since", () => {
  const folders = ["at-work", "went-idle", "idle-since", "closed", "quiet"].map((name) => read(name, minutes(0.5), name === "closed"));
  const activity: [string, Activity][] = [["at-work", { busy: true, at: minutes(0.1) }], ["went-idle", { busy: false, at: minutes(0.2) }], ["idle-since", { busy: false, at: minutes(5) }]];
  expect(changed([...folders, { path: "new" }, { path: "new-too" }, { path: "new-as-well" }], activity)).toEqual(["closed", "new", "new-as-well", "new-too", "went-idle"]);
});

test("nobody knows who is at work: only a folder that nobody read, or that was read later than now, can't wait", () => {
  expect(changed([read("a", minutes(0.1)), read("b", minutes(0.1), true), { path: "new" }, read("c", NOW)], "unknown")).toEqual(["new"]);
  expect(changed([read("a", minutes(-5))])).toEqual(["a"]);
});

test("one that couldn't be read is left alone for a minute", () => {
  expect(changed([{ path: "just-failed", unreadAt: minutes(0.5) }, { ...read("stopped-since", minutes(3), true), unreadAt: minutes(0.5) }, { path: "failed", unreadAt: minutes(1) }])).toEqual(["failed"]);
});

test("the others take turns, whoever waited longest first, and a failed try counts as one", () => {
  const folders = [read("a", minutes(3), true), read("b", minutes(9), true), read("quiet", minutes(12)), { ...read("broken", minutes(30)), unreadAt: minutes(2) }, read("fresh", minutes(0.5)), { path: "new" }];
  expect(waitingLongest(folders, NOW, 2)).toEqual(["quiet", "b"]);
});
