import { expect, test } from "bun:test";
import { lockState, type Owner, type ProcessTable } from "../workspaces/abandoned-lock";

const at = (second: number) => `Mon Dec 21 10:00:${String(second).padStart(2, "0")} 2026`;
const row = (group: number, parent: number, second: number, command = "git") => ({ group, parent, started: at(second), command });
type Rows = Record<number, ReturnType<typeof row>>;

// A shell (50) in its own group ran the owner (100) and now runs the checker (200).
const shell = row(50, 10, 1, "zsh");
const checker = row(50, 50, 40, "bun");
const owner: Owner = { host: "mac", pid: 100, group: 50, started: at(10), peers: ["50:" + at(1)] };
const leader: Owner = { ...owner, group: 100, peers: [] };

const state = (rows: Rows, of: Owner | undefined = owner, exact = true) => {
  const table: ProcessTable = new Map(Object.entries({ 1: row(1, 0, 0, "launchd"), 50: shell, 200: checker, ...rows }).map(([pid, value]) => [Number(pid), value]));
  const result = lockState(of, table, { host: "mac", pid: 200, exact });
  return result.kind === "held" ? result.reason : result.kind;
};

test.each<[string, Rows, Owner, string]>([
  ["the owner still runs", { 100: row(50, 50, 10) }, owner, "process 100 is still running"],
  ["everything is gone", {}, owner, "abandoned"],
  ["a child outlived it", { 101: row(50, 1, 12) }, owner, "process 101 it started is still running (git)"],
  ["a grandchild outlived it", { 101: row(50, 1, 12), 102: row(50, 101, 13) }, owner, "still running"],
  ["a child outlived a group leader", { 101: row(100, 1, 12) }, leader, "process 101 it started"],
  ["its PID belongs to someone else", { 100: row(100, 1, 30) }, owner, "abandoned"],
  ["its PID and group belong to someone else", { 100: row(100, 1, 30), 103: row(100, 100, 31) }, leader, "abandoned"],
  ["its PID belongs to someone else and a child lives", { 100: row(100, 1, 30), 101: row(50, 1, 12) }, owner, "process 101 it started"],
  ["a neighbour started something in the same group", { 300: row(50, 50, 30, "sleep") }, owner, "abandoned"],
  ["the checker started something", { 201: row(50, 200, 41, "ps"), 202: row(50, 201, 41) }, owner, "abandoned"],
  ["it ran on another computer", {}, { ...owner, host: "linux" }, "another computer"],
])("%s", (_, rows, of, expected) => expect(state(rows, of)).toContain(expected));

test("a peer that is PID 1 excuses nobody, because orphans go there", () => {
  const inside: Owner = { ...owner, group: 1, peers: ["1:" + at(0)] };
  expect(state({ 101: row(1, 1, 12) }, inside)).toContain("process 101 it started");
});

test("where start times and orphans cannot be trusted, a live PID and any newcomer hold", () => {
  expect(state({ 100: row(100, 1, 30) }, owner, false)).toContain("process 100 is still running");
  expect(state({ 300: row(50, 50, 30, "sleep") }, owner, false)).toContain("process 300 it started");
  expect(state({}, owner, false)).toBe("abandoned");
});

test("no record or no process list proves nothing", () => {
  const checker = { host: "mac", pid: 200, exact: true };
  expect(lockState(undefined, new Map(), checker)).toMatchObject({ kind: "held", reason: "no record of who left it" });
  expect(lockState(owner, undefined, checker)).toMatchObject({ kind: "held", reason: "the process list cannot be read" });
});
