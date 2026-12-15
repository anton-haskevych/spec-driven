import { expect, test } from "bun:test";
import { join } from "node:path";
import { desktopCaller } from "../runtime/codex/desktop-caller";
import { nativeThread } from "./codex-fixture";

const id = "01a277eb-ddda-7122-a46a-f4bcee51ec58";
const cwd = "/repo";
const version = "0.178.0-alpha.5";
const path = join("/home/.codex/sessions/2026/12/14", "rollout-2026-12-14T20-17-56-" + id + ".jsonl");
const thread = { ...nativeThread(id, cwd).thread, sessionId: id, status: { type: "notLoaded" }, path,
  cliVersion: version, ephemeral: false, attachedToThreadId: null };
const call = { id, cwd, version, home: "/home/.codex", observedAt: "now" };

test("only a live Desktop command can account for its own root outside the shared daemon", () => {
  const held = (file: string) => file === path;
  expect(desktopCaller(thread, call, held)).toMatchObject({ ref: { id }, cwd, status: "busy" });
  expect(desktopCaller(thread, call, () => false)).toBeUndefined();
  for (const change of [{ cwd: "/other" }, { id: "another" }, { sessionId: "wrong" }, { parentThreadId: "parent" },
    { source: "cli" }, { forkedFromId: "other" }, { status: { type: "idle" } }, { cliVersion: "different" },
    { path: "/tmp/rollout-" + id + ".jsonl" }, { path: path.replace(id, "other") }]) {
    expect(desktopCaller({ ...thread, ...change }, call, () => true)).toBeUndefined();
  }
});
