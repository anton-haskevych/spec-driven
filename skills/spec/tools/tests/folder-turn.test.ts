import { expect, test } from "bun:test";
import { processHolder } from "../core/pid-file";
import { bookkeeping } from "../hub/change";
import { openHub } from "../hub/open";
import { keepFolder, removeTurn } from "../trees/folder-turn";
import { sweepFolders } from "../trees/sweep";
import { valueOf } from "./hub-fixture";
import { gitStub } from "./stub-runner";

const MINUTE = 60_000;

test("a folder that was given away isn't removed until its claim had time to show, and one being removed isn't given away", () => {
  expect(keepFolder("/trees/a", 0)).toBeUndefined();
  expect(valueOf(removeTurn("/trees/a", MINUTE))).toBeUndefined();
  expect(keepFolder("/trees/a", 9 * MINUTE), "the next one asks for it").toBeUndefined();
  expect(valueOf(removeTurn("/trees/a", 12 * MINUTE)), "it counts from the last time").toBeUndefined();
  const end = valueOf(removeTurn("/trees/a", 20 * MINUTE));
  expect(keepFolder("/trees/a", 21 * MINUTE)).toContain("being removed");
  expect(keepFolder("/trees/b", 21 * MINUTE)).toBeUndefined();
  end?.();
  expect(keepFolder("/trees/a", 21 * MINUTE)).toBeUndefined();
});

test("a removal that died holds nobody up", () => {
  const hub = valueOf(openHub());
  valueOf(bookkeeping.takeLease(hub, "folder /trees/c", "removed by " + processHolder(2 ** 22 + 1), 0, 10 * MINUTE));
  hub.close();
  expect(keepFolder("/trees/c", MINUTE)).toBeUndefined();
});

test("finished folders are looked for at most once an hour, and not by a Codex session", () => {
  const started: string[] = [];
  const sweep = (minute: number, env = {}) => sweepFolders("/crm", { runner: gitStub({ commonDir: "/tmp/spec-sweep/.git" }), env }, (argv) => { started.push(argv.slice(2).join(" ")); return 2 ** 22 + 1; }, minute * MINUTE);
  sweep(0, { CODEX_THREAD_ID: "c0ffee12-0f75-4623-beeb-95b1e6509824" });
  expect(started).toEqual([]);
  for (const minute of [0, 30, 59]) sweep(minute);
  expect(started).toEqual(["trees prune --auto --wait"]);
  sweep(61);
  expect(started).toHaveLength(2);
});
