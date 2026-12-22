import { expect, test } from "bun:test";
import { attemptsWithoutProgress } from "../crew/attempts";
import { endedWorkers } from "../crew/closed-work";
import type { LaunchReleased } from "../crew/launch-released";
import { LOCAL_CODEX } from "../runtime/sessions";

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
  ["the same done tasks again", [attempt({ doneTasks: ["1.1"] }), attempt({ ownCommits: 1, doneTasks: ["1.1"] })], 1],
  ["one that cannot be read neither counts nor resets", [idle, unread, idle], 2],
] as const)("%s", (_, attempts, expected) => {
  expect(attemptsWithoutProgress(attempts)).toBe(expected);
});

test("only the sessions of this phase's own closed launches in that folder count as its ended workers", () => {
  const facts = [attempt({ session: "aaaaaaaa-1", backgroundId: "aaaaaaaa" }), attempt({ session: "thread-1", source: LOCAL_CODEX }),
    attempt({ session: "bbbbbbbb-1", cwd: "/elsewhere" }), attempt({ session: "cccccccc-1", target: { kind: "execute", spec: "alpha", id: "2" } })];
  const ended = endedWorkers(facts.map(fact => ({ file: "f", fact })), { spec: "alpha", phase: "1" }, "/lane");
  expect(["aaaaaaaa-1", "codex-thread-1", "bbbbbbbb-1", "cccccccc-1", "a-person"].filter(ended)).toEqual(["aaaaaaaa-1", "codex-thread-1"]);
});
