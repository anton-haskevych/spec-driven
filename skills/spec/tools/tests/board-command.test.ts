import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOARD_USAGE, boardCommand, boardOutput, parseBoardArgs, type BoardDeps } from "../commands/board";
import { claimCommand } from "../commands/claim";
import { listCommand } from "../commands/list";
import { buildBoard } from "../board/lanes";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { asyncStubRunner, strictRunner, stubRunner } from "./stub-runner";

test("invalid board and claim arguments stop before any checkout reads", async () => {
  const deps = { runner: strictRunner([]), asyncRunner: asyncStubRunner([]), claudeHome: "/unused", now: NOW, env: {} };
  expect(await boardCommand("/unused", ["soon"], deps)).toBe("board: unknown lane soon (focus, flight, ready, noCode, blocked, you)");
  for (const args of [["--fast"], ["ready", "--who", "taras"], ["focus", "--who"], ["flight", "--for", "me"], ["ready", "--keep", "mine"]]) {
    expect(await boardCommand("/unused", args, deps)).toBe(`usage: ${BOARD_USAGE}`);
  }
  expect(await claimCommand("/unused", ["take", "a"], { ...deps, host: "laptop" })).toStartWith("usage: claim take");
  expect(deps.runner.calls).toBeEmpty();
  expect(deps.asyncRunner.calls).toBeEmpty();
});

test("owner filtering preserves focus position and only narrows the ready lane", () => {
  const inputs = boardInputs([
    specFixture("first", { meta: { focus: "must" }, reviewed: true, phases: [phaseState()] }),
    specFixture("second", { meta: { focus: "must", owner: "Taras Korpach" }, reviewed: true, phases: [phaseState()] }),
    specFixture("mine", { meta: { owner: "spec-tests" }, reviewed: true, phases: [
      phaseState(), phaseState({ id: "2", edges: phaseEdges({ needs: ["1"] }) }),
    ] }),
    specFixture("typo", { meta: { ownerInvalid: true }, reviewed: true, phases: [phaseState()] }),
  ]);
  const loaded = { ok: true, value: buildBoard(inputs, NOW, "spec-tests") } as const;
  const show = (...args: string[]) => {
    const parsed = parseBoardArgs(args);
    if (typeof parsed === "string") throw Error(parsed);
    return boardOutput(loaded, parsed);
  };
  expect(show("focus", "--who", "taras", "--local")).toContain("\n\nFOCUS · taras\n  MUST\n  2  second  left: code 1  ready 1  — (Taras Korpach)\n```");
  const specs = (rows: { spec: string }[]) => rows.map(r => r.spec).sort();
  const theirs = JSON.parse(show("--for", "taras", "--json")).board;
  expect(specs(theirs.lanes.ready)).toEqual(["first", "second"]);
  expect(specs(theirs.lanes.blocked)).toEqual(["mine"]);
  const kept = JSON.parse(show("ready", "--for", "me", "--keep", "second", "--json")).board;
  expect(specs(kept.lanes.ready)).toEqual(["first", "mine", "second"]);
});

describe("when the board can't be built", () => {
  const project = mkdtempSync(join(tmpdir(), "spec-board-nogit-"));
  mkdirSync(join(project, "docs/specs/a"), { recursive: true });
  writeFileSync(join(project, "docs/specs/a/CLAUDE.md"), "---\nstatus: active\n---\n");
  const deps: BoardDeps = { runner: stubRunner([]), asyncRunner: asyncStubRunner([]), claudeHome: project, now: NOW, env: {} };
  afterAll(() => rmSync(project, { recursive: true, force: true }));

  test("board --json says why, with a null board", async () => {
    expect(JSON.parse(await boardCommand(project, ["--json"], deps))).toEqual({ board: null, error: "no default branch yet (origin/HEAD is unset and nobody read origin)" });
  });

  test("list falls back to the table and says why", async () => {
    const output = await listCommand(project, [], deps);
    expect(output).toContain("## Open specs (1)");
    expect(output).toEndWith("board unavailable: no default branch yet (origin/HEAD is unset and nobody read origin)");
  });
});
