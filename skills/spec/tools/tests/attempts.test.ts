import { expect, test } from "bun:test";
import { attemptsWithoutProgress } from "../crew/attempts";
import { endedWorkers } from "../crew/closed-work";
import type { Closing, Worker } from "../crew/rules/crews";

const idle: Closing = { ownCommits: 0, doneTasks: [] };
const committed: Closing = { ...idle, ownCommits: 1 };
const unread: Closing = { doneTasks: ["1.9"] };
const attempt = (closing: Closing): Closing => ({ ...idle, ...closing });

// Newest first, as a tick reads them.
test.each([
  ["never tried", [], 0],
  ["a startup merge or a note only", [idle], 1],
  ["two in a row", [idle, idle], 2],
  ["a commit in the newest", [committed, idle, idle], 0],
  ["progress, then nothing", [idle, committed, idle], 1],
  ["a tick without a commit", [attempt({ doneTasks: ["1.1", "1.2"] }), attempt({ doneTasks: ["1.1"] })], 0],
  ["the same done tasks again", [attempt({ doneTasks: ["1.1"] }), attempt({ ownCommits: 1, doneTasks: ["1.1"] })], 1],
  ["one that cannot be read neither counts nor resets", [idle, unread, idle], 2],
] as const)("%s", (_, attempts, expected) => {
  expect(attemptsWithoutProgress(attempts)).toBe(expected);
});

test("only the sessions of this phase's own ended workers in that folder count as its ended workers", () => {
  const worker = (session: string, more: Partial<Worker> = {}): Worker => ({ id: session, project: "p", host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 0, state: "ended", cwd: "/lane", session, closing: idle, ...more });
  const workers = [worker("aaaaaaaa-1"), worker("codex-thread-1", { host: "codex" }), worker("bbbbbbbb-1", { cwd: "/elsewhere" }), worker("cccccccc-1", { target: "2" }), worker("dddddddd-1", { state: "started" })];
  const ended = endedWorkers({ ok: true, value: workers }, { spec: "alpha", phase: "1" }, "/lane");
  expect(["aaaaaaaa-1", "codex-thread-1", "bbbbbbbb-1", "cccccccc-1", "dddddddd-1", "a-person"].filter(ended)).toEqual(["aaaaaaaa-1", "codex-thread-1"]);
});
