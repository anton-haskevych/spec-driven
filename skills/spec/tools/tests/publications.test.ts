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
  valueOf(begin(at, { now: 1, sender: RUNNING }));
  expect(begin(at, { now: 2 })).toMatchObject({ ok: false, reason: expect.stringContaining("in progress") });
  expect(isMine(at)).toBe(false);
  expect(begin(at, { now: 2 * HOUR }).ok, "its number is somebody else's by now").toBe(true);
  valueOf(leave(at));
  valueOf(begin(at, { now: 3 * HOUR, sender: GONE }));
  expect(begin(at, { now: 3 * HOUR }).ok).toBe(true);
});

test("what was sent without an answer stays until it is finished or settled by another command", () => {
  const at = place("two");
  valueOf(begin(at));
  valueOf(note(at, sent));
  valueOf(leave(at));
  expect(isUnfinished(at)).toBe(true);
  const other = { ...at, key: "another command's" };
  expect(begin(other).ok).toBe(false);
  expect(valueOf(begin(at))).toEqual({ prior: sent, isForeign: false });
  valueOf(leave(at));
  expect(valueOf(begin(other, { adopts: true }))).toEqual({ prior: sent, isForeign: true });
  valueOf(leave(other));
  valueOf(begin(at, { adopts: true }));
  valueOf(note(at, undefined));
  valueOf(leave(at));
  expect(isUnfinished(at)).toBe(false);
  expect(begin(other).ok).toBe(true);
  expect(note(at, sent).ok, "it isn't this author's any more").toBe(false);
});

test("resolved documents wait for their own command first, and for nobody after a while", () => {
  const at = place("three"), other = { ...at, key: "another command's" };
  valueOf(begin(at, { now: HOUR }));
  valueOf(note(at, { ...sent, resolution: "b".repeat(40) }, HOUR));
  valueOf(leave(at));
  const blocked = begin(other, { adopts: true, now: HOUR + 1 });
  expect(blocked).toMatchObject({ ok: false, reason: expect.stringContaining("original session") });
  expect(!blocked.ok && blocked.reason).not.toContain("resolve-docs --push");
  expect(begin(other, { adopts: true, now: 2 * HOUR }).ok).toBe(true);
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
