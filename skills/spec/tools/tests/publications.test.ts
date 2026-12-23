import { expect, test } from "bun:test";
import { processHolder } from "../core/pid-file";
import { openHub } from "../hub/open";
import { begin, isMine, isUnfinished, leave, note } from "../publish/publications";
import { takeMainFolder, waitForMainFolder } from "../workspaces/main-folder-turn";
import { valueOf } from "./hub-fixture";

const HOUR = 60 * 60_000;
// The parent of the test runs as long as the test does, and nobody has the other number.
const RUNNING = processHolder(process.ppid), GONE = processHolder(2 ** 22 + 1);
const place = (branch: string) => ({ commonDir: "/crm/.git", branch, key: "mine" });
const sent = { source: "a".repeat(40), warnings: [] };

test("only one command at a time publishes a branch, and one that died leaves its place", () => {
  const at = place("one");
  valueOf(begin(at, 1, RUNNING));
  expect(begin(at, 2)).toMatchObject({ ok: false, reason: expect.stringContaining("in progress") });
  expect(isMine(at)).toBe(false);
  expect(begin(at, 2 * HOUR).ok, "its number is somebody else's by now").toBe(true);
  valueOf(leave(at));
  valueOf(begin(at, 3 * HOUR, GONE));
  expect(begin(at, 3 * HOUR).ok).toBe(true);
});

test("what was sent without an answer stays with its author until it is finished", () => {
  const at = place("two");
  valueOf(begin(at));
  valueOf(note(at, sent));
  valueOf(leave(at));
  expect(isUnfinished(at)).toBe(true);
  expect(begin({ ...at, key: "somebody else's" }).ok).toBe(false);
  expect(valueOf(begin(at))).toEqual(sent);
  valueOf(note(at, undefined));
  valueOf(leave(at));
  expect(isUnfinished(at)).toBe(false);
  expect(begin({ ...at, key: "somebody else's" }).ok).toBe(true);
  expect(note(at, sent).ok, "it isn't this author's any more").toBe(false);
});

test("a turn on the main folder ends when it is given back", () => {
  const hub = valueOf(openHub());
  try {
    const giveBack = valueOf(waitForMainFolder("/turns/.git"));
    expect(takeMainFolder(hub, "/turns/.git")).toBeUndefined();
    giveBack();
    expect(takeMainFolder(hub, "/turns/.git")).toBeDefined();
  } finally { hub.close(); }
});
