import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBoardInputs, loadRuntimeBoardInputs } from "../board/load";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import { claim } from "./factories";
import { boardCommand, type BoardDeps } from "../commands/board";
import { listCommand } from "../commands/list";
import { NOW } from "./board-factories";
import { anonymousRunner, isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { roundFor } from "./after-round";
import { cannedGh } from "./stub-runner";

describe("board and list commands (real git)", () => {
  let repo: TestRepo;
  const claudeHome = mkdtempSync(join(tmpdir(), "spec-board-claude-"));
  mkdirSync(join(claudeHome, "sessions"));
  const asyncRunner = cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list"], { stdout: "[]" }]]);
  const deps: BoardDeps = { runner: isolatedRunner, asyncRunner, claudeHome, now: NOW, env: {} };

  beforeAll(() => {
    repo = repoWithOrigin("spec-board-command-");
    repo.write("docs/specs/a/CLAUDE.md", "---\nstatus: active\npriority: p1\n---\n");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1 — One → `phases/phase-1-one.md`\n- [ ] Phase 2 — Two → `phases/phase-2-two.md`\n");
    repo.write("docs/specs/a/phases/phase-1-one.md", "---\nneeds: []\n---\n- [ ] item\n");
    repo.write("docs/specs/a/phases/phase-2-two.md", "---\nneeds: [1]\n---\n- [ ] item\n");
    repo.write("docs/specs/a/reviews/2026-10-01-panel.md", "# panel\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
  });

  afterAll(() => {
    repo.cleanup();
    rmSync(claudeHome, { recursive: true, force: true });
  });

  test("a refresh uses one worktree list and an unreadable list never abandons a claim", async () => {
    const git = gitAt(repo.dir, isolatedRunner);
    const held = claim({ spec: "a", workspace: repo.dir });
    let lists = 0;
    let broken = false;
    const runner: Runner = { run(argv, options) {
      if (argv.includes("worktree") && argv.includes("list")) {
        lists++;
        if (broken) return { code: 1, stdout: "", stderr: "unreadable" };
      }
      return isolatedRunner.run(argv, options);
    } };
    const runtime = () => loadRuntimeBoardInputs(repo.dir, { local: true }, { runner, asyncRunner, readers: [] }, NOW);
    const legacy = () => loadBoardInputs(repo.dir, { local: true, readNow: "own" }, { ...deps, runner }, NOW);
    expect((await runtime()).ok).toBeTrue();
    expect(lists).toBe(1);
    holdInHub(git, held);
    try {
      const claims = [{ claim: held, status: "unknown" }];
      expect(await legacy()).toMatchObject({ ok: true, value: { claims } });
      expect(lists).toBe(2);
      broken = true;
      expect(await legacy()).toEqual({ ok: false, reason: expect.stringContaining("unreadable") });
      expect(lists).toBe(3);
    } finally { forgetClaims(git); }
    expect(await runtime()).toMatchObject({ ok: false, reason: expect.stringContaining("unreadable") });
    expect(lists).toBe(4);
  });

  test("board --json prints the versioned model for agents", async () => {
    const { board } = JSON.parse(await boardCommand(repo.dir, ["--json", "--local"], deps));
    expect(board.version).toBe(4);
    expect(board.base.mode).toBe("local");
    expect(board.lanes.ready.map((row: { spec: string; phase: string; title: string }) => `${row.spec}#${row.phase} ${row.title}`)).toEqual(["a#1 One"]);
    expect(board.lanes.blocked).toEqual([{ spec: "a", phase: "2", reasons: ["needs 1"] }]);
  });

  test("board <lane> prints that lane alone, in a code fence", async () => {
    const output = await boardCommand(repo.dir, ["ready", "--local"], deps);
    expect(output).toStartWith("```\nspec board · work · local, origin/main as of ");
    expect(output).toContain("READY");
    expect(output).not.toContain("BLOCKED");
    expect(output).toEndWith("\n```");
  });

  test("board focus prints the FOCUS lane alone, none when no spec has focus:", async () => {
    const output = await boardCommand(repo.dir, ["focus", "--local"], deps);
    expect(output).toContain("\n\nFOCUS\n  none\n```");
    expect(output).not.toContain("READY");
  });

  test("list with no arguments prints the whole board and when it was read; a filter keeps the table", async () => {
    await roundFor(repo.dir, NOW);
    const board = await listCommand(repo.dir, [], deps);
    expect(board).toStartWith("```\nspec board · work · origin/main ");
    expect(board).toContain("· read <1s ago");
    expect(board).toContain("NEEDS YOU");
    expect(board).not.toContain("unavailable");
    expect(await listCommand(repo.dir, ["p1"], deps)).toContain("## Open specs (1)");
    expect(await listCommand(repo.dir, ["table"], deps)).toContain("| a | active | p1 |");
  });
});

describe("board focus --who (real git)", () => {
  let repo: TestRepo;
  const claudeHome = mkdtempSync(join(tmpdir(), "spec-board-who-claude-"));
  mkdirSync(join(claudeHome, "sessions"));
  const deps: BoardDeps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, claudeHome, now: NOW, env: {} };
  const spec = (name: string, meta: string) => {
    repo.write(`docs/specs/${name}/CLAUDE.md`, `---\nstatus: active\n${meta}---\n`);
    repo.write(`docs/specs/${name}/progress.md`, `- [ ] Phase 1 — One → \`phases/phase-1-one.md\`\n`);
    repo.write(`docs/specs/${name}/phases/phase-1-one.md`, "---\nneeds: []\n---\n- [ ] item\n");
    repo.write(`docs/specs/${name}/reviews/2026-10-01-panel.md`, "# panel\n");
  };

  beforeAll(() => {
    repo = repoWithOrigin("spec-board-who-");
    spec("first", "focus: must\n");
    spec("second", "focus: must\nowner: Taras Korpach\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
  });

  afterAll(() => {
    repo.cleanup();
    rmSync(claudeHome, { recursive: true, force: true });
  });

  test("me with nothing on the board is none", async () => {
    expect(await boardCommand(repo.dir, ["--who", "me", "--local"], deps)).toContain("\n\nSPEC-TESTS\n  owns  —\n  (--local: no claims or PRs)\n\nFOCUS · me\n  none\n\nIN FLIGHT");
  });

  test("bare --who opens with the person section; --json carries it as people whatever the lane", async () => {
    expect(await boardCommand(repo.dir, ["--who", "taras", "--local"], deps)).toContain(" need you\n\nTARAS\n  owns  second ready 1\n  (--local: no claims or PRs)\n\nFOCUS · taras\n");
    expect(await boardCommand(repo.dir, ["focus", "--who", "taras", "--local"], deps)).not.toContain("TARAS");
    const { board } = JSON.parse(await boardCommand(repo.dir, ["focus", "--who", "taras", "--json", "--local"], deps));
    expect(board.me).toBe("spec-tests");
    expect(board.lanes.focus.map((row: { spec: string; position: number }) => [row.spec, row.position])).toEqual([["second", 2]]);
    expect(board.people).toEqual([{ person: "taras", mine: false, owns: [{ spec: "second", now: { kind: "ready", phases: ["1"], step: "execute" } }], onNow: [], prs: [], local: true }]);
    const { board: plain } = JSON.parse(await boardCommand(repo.dir, ["--json", "--local"], deps));
    expect(plain).not.toHaveProperty("people");
  });
});

describe("board ready --for (real git)", () => {
  let repo: TestRepo;
  const claudeHome = mkdtempSync(join(tmpdir(), "spec-board-for-claude-"));
  mkdirSync(join(claudeHome, "sessions"));
  const deps: BoardDeps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, claudeHome, now: NOW, env: {} };
  const spec = (name: string, meta: string) => {
    repo.write(`docs/specs/${name}/CLAUDE.md`, `---\nstatus: active\n${meta}---\n`);
    repo.write(`docs/specs/${name}/progress.md`, "- [ ] Phase 1 — One → `phases/phase-1-one.md`\n- [ ] Phase 2 — Two → `phases/phase-2-two.md`\n");
    repo.write(`docs/specs/${name}/phases/phase-1-one.md`, "---\nneeds: []\n---\n- [ ] item\n");
    repo.write(`docs/specs/${name}/phases/phase-2-two.md`, "---\nneeds: [1]\n---\n- [ ] item\n");
    repo.write(`docs/specs/${name}/reviews/2026-10-01-panel.md`, "# panel\n");
  };
  const lanes = async (args: string[], runner = isolatedRunner) => {
    const { board } = JSON.parse(await boardCommand(repo.dir, [...args, "--json", "--local"], { ...deps, runner }));
    const specs = (rows: { spec: string }[]) => rows.map((row) => row.spec).toSorted();
    return { ready: specs(board.lanes.ready), blocked: specs(board.lanes.blocked), who: board.who };
  };

  beforeAll(() => {
    repo = repoWithOrigin("spec-board-for-");
    spec("mine", "owner: spec-tests\n");
    spec("shared", "");
    spec("theirs", "owner: Taras Korpach\n");
    spec("typo", "owner: [taras]\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
  });

  afterAll(() => {
    repo.cleanup();
    rmSync(claudeHome, { recursive: true, force: true });
  });

  test("keeps the ready rows mine or nobody's; other lanes keep everyone's", async () => {
    const everyone = ["mine", "shared", "theirs", "typo"];
    expect(await lanes(["ready", "--for", "me"])).toEqual({ ready: ["mine", "shared"], blocked: everyone, who: undefined });
  });

  test("--for me with no git name shows everyone, says so, and marks who as unknown", async () => {
    expect(await lanes(["ready", "--for", "me"], anonymousRunner)).toEqual({ ready: ["mine", "shared", "theirs", "typo"], blocked: ["mine", "shared", "theirs", "typo"], who: { unknown: true } });
    const text = await boardCommand(repo.dir, ["ready", "--for", "me", "--local"], { ...deps, runner: anonymousRunner });
    expect(text).toContain("\nCan't tell who you are (no git user.name): showing everyone's work, owners marked.\n\nREADY");
  });
});
