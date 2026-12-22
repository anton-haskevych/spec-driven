import { expect, test } from "bun:test";
import { attemptsWithoutProgress } from "../crew/attempts";
import type { LaunchReleased } from "../crew/launch-released";

const attempt = (more: Partial<LaunchReleased>): LaunchReleased => ({ schemaVersion: 1, launchKey: "k", target: { kind: "execute", spec: "alpha", id: "1" },
  run: "run.md", cwd: "/lane", source: { runtime: "claude", key: "claude-code" }, session: "s", at: "2026-12-22T10:00:00Z", ownCommits: 0, doneTasks: [], ...more });
const idle = attempt({});
const committed = attempt({ ownCommits: 1 });
const unread = attempt({ ownCommits: undefined, doneTasks: ["1.9"] });

// Newest first, as a tick reads them.
test.each([
  ["never tried", [], 0],
  ["a startup merge or a note only", [idle], 1],
  ["two in a row", [idle, idle], 2],
  ["a commit in the newest", [committed, idle, idle], 0],
  ["progress, then nothing", [idle, committed, idle], 1],
  ["a tick without a commit", [attempt({ doneTasks: ["1.1", "1.2"] }), attempt({ doneTasks: ["1.1"] })], 0],
  ["the same done tasks again", [attempt({ doneTasks: ["1.1"] }), attempt({ doneTasks: ["1.1"] }), committed], 2],
  ["one that cannot be read neither counts nor resets", [idle, unread, idle], 2],
] as const)("%s", (_, attempts, expected) => {
  expect(attemptsWithoutProgress(attempts)).toBe(expected);
});
