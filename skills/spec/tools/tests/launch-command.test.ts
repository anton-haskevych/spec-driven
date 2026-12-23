import { describe, expect, test } from "bun:test";
import { launchCommand } from "../commands/launch";
import type { Placement } from "../trees/place";
import { stubRunner } from "./stub-runner";

// Every start asks git whether a release holds the spec. Anything else would open a session.
const started = ({ calls }: ReturnType<typeof stubRunner>) => calls.filter(([program]) => program !== "git");

describe("launchCommand", () => {
  const added: Placement = { kind: "added", path: "/trees/spec-board-pr-b", branch: "feat/spec-board-pr-b", how: "created", setup: { copied: [] } };

  test("execute with a phase places the tree, then launches in it", async () => {
    const runner = stubRunner([]);
    const places: string[] = [];
    const report = await launchCommand("/work/repo", ["execute", "spec-board", "phase-6"], { place: async (spec, phase) => {
      places.push(`${spec} ${phase}`);
      return { ok: true, value: added };
    }, env: {}, runner });
    expect(places).toEqual(["spec-board 6"]);
    expect(report).toBe([
      "Tree: /trees/spec-board-pr-b · feat/spec-board-pr-b · new branch from origin",
      "launch: run this in a new terminal: cd '/trees/spec-board-pr-b' && claude -n 'spec-board execute 6' '/spec-driven:spec execute spec-board 6'",
    ].join("\n"));
  });

  test("a busy tree is reported and nothing launches", async () => {
    const runner = stubRunner([]);
    const report = await launchCommand("/w", ["execute", "spec-board", "6"], { place: async () => ({
      ok: true,
      value: { kind: "busy", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b", holder: "after spec-board 5b (s-1)" },
    }), env: { TERM_PROGRAM: "iTerm.app" }, runner });
    expect(report).toBe("launch: /trees/spec-board-pr-b is busy, after spec-board 5b (s-1); not launched");
    expect(started(runner)).toEqual([]);
  });

  test("babysit places the PR group's existing tree, then launches in it", async () => {
    const places: unknown[] = [];
    const report = await launchCommand("/w", ["babysit", "spec-board", "B"], { place: async (spec, phase, options) => {
      places.push([spec, phase, options]);
      return { ok: true, value: { kind: "found", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b" } };
    }, env: {}, runner: stubRunner([]) });
    expect(places).toEqual([["spec-board", "pr-B", { existingOnly: true }]]);
    expect(report).toBe([
      "Tree: /trees/spec-board-pr-b · feat/spec-board-pr-b · existing",
      "launch: run this in a new terminal: cd '/trees/spec-board-pr-b' && claude -n 'spec-board babysit B' '/spec-driven:spec babysit spec-board B'",
    ].join("\n"));
  });

  test("a hand launch of execute is never gated by owner", async () => {
    const places: unknown[] = [];
    await launchCommand("/w", ["execute", "spec-board", "6"], { place: async (spec, phase, options) => {
      places.push([spec, phase, options]);
      return { ok: true, value: { kind: "found", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b" } };
    }, env: {}, runner: stubRunner([]) });
    expect(places).toEqual([["spec-board", "6", {}]]);
  });

  test("babysit with no tree for the group launches nothing", async () => {
    const report = await launchCommand("/w", ["babysit", "spec-board", "B"], { place: async () => ({ ok: false, reason: "no tree for feat/spec-board-pr-b" }), env: {}, runner: stubRunner([]) });
    expect(report).toBe("launch: no tree for feat/spec-board-pr-b");
  });

  test("bad arguments never place a tree; without a phase it launches where it is", async () => {
    const place = async () => { throw new Error("must not place"); };
    expect(await launchCommand("/w", ["execute", "spec-board", "six"], { place, env: {}, runner: stubRunner([]) })).toBe("launch: not a phase id: six");
    expect(await launchCommand("/w", ["prep", "gift-cards"], { place, env: {}, runner: stubRunner([]) })).toStartWith("launch: run this in a new terminal: cd '/w' && ");
  });

  test("a flag or terminal control in settings is rejected before placement", async () => {
    const place = async () => { throw new Error("must not place"); };
    for (const model of ["--flag extra", "-p", "opus\rcommand", "opus\x1b"]) {
      const env = { SPEC_LAUNCH_MODEL: model, TMUX: "1" };
      expect(await launchCommand("/w", ["execute", "alpha", "1"], { place, env, runner: stubRunner([]) })).toContain("SPEC_LAUNCH_MODEL");
    }
  });

  test("an invalid checkout from placement is never typed into a terminal", async () => {
    const runner = stubRunner([]);
    for (const path of ["", "relative", "/w\nnext"]) {
      const env = { TERM_PROGRAM: "iTerm.app" };
      const place = async () => ({ ok: true as const, value: { ...added, path } });
      expect(await launchCommand("/w", ["execute", "alpha", "1"], { place, env, runner })).toContain("checkout");
    }
    expect(started(runner)).toEqual([]);
  });

  test("a lost reply does not offer to run the same command again", async () => {
    const runner = stubRunner([[["osascript"], { code: 1, stderr: "timed out after 15000 ms" }]]);
    const place = async () => { throw new Error("must not place"); };
    const reply = await launchCommand("/w", ["prep", "alpha"], { place, env: { TERM_PROGRAM: "iTerm.app" }, runner });
    expect(reply).toContain("unknown");
    expect(reply).not.toContain("claude -n");
    expect(runner.calls).toHaveLength(1);
  });
});
