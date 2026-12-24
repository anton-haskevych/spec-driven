import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../dispatch";
import { rotationDue } from "../crew/rules/rotation-due";
import { change } from "../hub/change";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { valueOf } from "./hub-fixture";
import { reply } from "./transcript-lines";

test.each([
  [649_999, 828_400, false], [650_000, 828_400, true],
  [167_999, 200_000, false], [168_000, 200_000, true],
  [650_000, undefined, true], [undefined, undefined, false], [undefined, 200_000, false],
])("%p tokens in a window of %p: %p", (tokens, window, due) => {
  expect(rotationDue({ tokens, window })).toBe(due);
});

describe("the hooks as Claude starts them", () => {
  const OTHER = "4efef1e3-0f75-4623-beeb-95b1e6509824";
  let crew: CrewInHub, dir: string;
  beforeEach(async () => {
    crew = await crewInHub();
    dir = mkdtempSync(join(tmpdir(), "rotation-due-"));
  });
  afterEach(() => { crew.cleanup(); rmSync(dir, { recursive: true, force: true }); });

  function hook(script: "after-step" | "hub-news", event: string, { tokens, window, session = OWN, ...more }: { tokens: number; window?: number; session?: string; source?: string; prompt?: string }): string {
    const transcript = join(dir, "chat.jsonl");
    writeFileSync(transcript, reply("m1", { read: tokens }));
    const payload = { session_id: session, hook_event_name: event, cwd: crew.root, transcript_path: transcript, ...(window && { context_window: { context_window_size: window } }), ...more };
    const said = Bun.spawnSync(["bun", join(import.meta.dir, "..", "hooks", `${script}.ts`)], { stdin: Buffer.from(JSON.stringify(payload)), env: { ...process.env, SPEC_HUB: crew.hub.root, TMPDIR: dir, CLAUDE_CONFIG_DIR: dir } }).stdout.toString();
    return said && JSON.parse(said).hookSpecificOutput.additionalContext;
  }
  const step = (tokens: number, more: { window?: number; session?: string } = {}) => hook("after-step", "PostToolBatch", { tokens, ...more });

  test("the overseer is told to move its crew, and never to hand off a phase", () => {
    expect(step(510_000)).toBe("");
    const said = step(653_000);
    expect(said).toStartWith("spec-driven context: ~653K tokens.");
    expect(said).toMatch(/bun ".*\/tools\/spec\.ts" crew rotate --spec alpha/);
    expect(said).not.toContain("run /spec handoff");
    expect(said).not.toContain("500K");
  });

  test("on a small window it comes at the first step and every eighth, also for a paused crew", () => {
    crew.change({ state: "paused" });
    const said = Array.from({ length: 9 }, () => {
      const line = step(170_000, { window: 200_000 });
      // Its payload names no window, so it can't tell. It must not start the count anew either.
      expect(hook("hub-news", "UserPromptSubmit", { tokens: 170_000, prompt: "How is it going?" })).toBe("");
      return line;
    });
    expect(said.map((line) => line.includes("crew rotate"))).toEqual([true, ...Array.from({ length: 7 }, () => false), true]);
  });

  test("the crew of the whole board is named by no spec", async () => {
    crew.cleanup();
    crew = await crewInHub({});
    expect(step(653_000)).toMatch(/crew rotate[^-]*$/m);
  });

  test("a chat that began a move is left alone for an hour, whatever came of it", () => {
    const began = (ago: number) => valueOf(change(crew.crews.hub, (db) => {
      db.run("DELETE FROM rotations");
      db.run("INSERT INTO rotations (id, run, n, by_overseer, title, stage, sender, made_at) VALUES ('x', ?, 2, ?, 'alpha oversee-crew 2', 'cancelled', 'p', ?)", [crew.runs()[0]!.id, OWN, Date.now() - ago]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    }));
    began(5 * 60_000);
    expect(step(653_000)).toBe("");
    began(61 * 60_000);
    expect(step(653_000)).toContain("crew rotate");
  });

  test("a chat that left the crew has nothing to hand off. With a phase of its own it has, like every other session", () => {
    crew.change({ overseer: OTHER });
    expect(step(720_000)).toBe("");
    valueOf(change(crew.crews.hub, (db) => {
      db.run("INSERT INTO claims (project, spec, phase, session, person, machine, cwd, taken_at, remote_sha) VALUES ('p', 'tags', '7', ?, 'anton', 'mac', '/tags', '2026-12-24T10:00:00Z', 'c1')", [OWN]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    }));
    expect(step(720_000)).toContain("run /spec handoff");
    expect(step(720_000, { session: "a-worker" })).toContain("run /spec handoff");
  });

  // Claude drops the hooks of a skill when it reopens a chat. The prompt hook belongs to the plugin and stays.
  test("a reopened overseer hears it with its next prompt, and nobody else does there", () => {
    const prompt = (session: string) => hook("hub-news", "UserPromptSubmit", { tokens: 653_000, session, prompt: "<task-notification>\n</task-notification>" });
    expect(prompt(OWN)).toContain("crew rotate --spec alpha");
    expect(prompt("a-worker")).toBe("");
  });

  test("after a summary the overseer reads the briefing first, and is reminded although the count is low again", () => {
    const summarized = hook("hub-news", "SessionStart", { tokens: 20_000, source: "compact" });
    expect(summarized).toContain("Don't act on the summary");
    expect(summarized.indexOf("crew overseer --spec alpha")).toBeLessThan(summarized.indexOf("crew rotate --spec alpha"));
    const later = Array.from({ length: 8 }, () => step(30_000));
    expect(later.map(Boolean)).toEqual([...Array.from({ length: 7 }, () => false), true]);
    expect(later.at(-1)).toContain("summarized");
    crew.change({ overseer: OTHER });
    expect(step(30_000)).toBe("");
    expect(hook("hub-news", "SessionStart", { tokens: 20_000, source: "compact" })).toContain("no longer runs the alpha crew");
    expect(hook("hub-news", "SessionStart", { tokens: 20_000, source: "compact", session: "a-worker" })).toBe("");
  });
});
