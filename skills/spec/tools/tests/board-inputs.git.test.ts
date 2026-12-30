import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { buildBoard } from "../board/lanes";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { boardMe, loadBoardInputs, repoName, type BoardRunners } from "../board/load";
import { forgetClaims, holdInHub, pushClaim } from "./claims-in-hub";
import { gitAt } from "../core/git";
import { renderBoard } from "../board/render";
import { NOW } from "./board-factories";
import type { RunOptions } from "../core/run";
import { anonymousRunner, isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { cannedGh } from "./stub-runner";
import { hubFolder } from "./hub-fixture";
import { createTree } from "./tree";
import { joinedRepo } from "./joined-repo";
import { sessionCommand } from "../commands/session";
import { checkJoinedBoardReads } from "./board-round";

let home: ReturnType<typeof hubFolder>;
const shared = process.env.SPEC_HUB;
beforeEach(() => { home = hubFolder(); process.env.SPEC_HUB = home.root; });
afterEach(() => { process.env.SPEC_HUB = shared; home[Symbol.dispose](); });

const runners: BoardRunners = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, claudeHome: "/no/claude/home" };

// As a command does it: the remote first, then what the hub has.
async function loadAfterRound(...[dir, request, readers, now = new Date()]: Parameters<typeof loadBoardInputs>) {
  if (!request.local) expect(await bringUpToDate(dir, readers, { every: 0, now: () => now.getTime() })).toBeTrue();
  return loadBoardInputs(dir, request, readers, now);
}

async function loadBoard(...[dir, request, readers, now = new Date()]: Parameters<typeof loadBoardInputs>) {
  const inputs = await loadAfterRound(dir, request, readers, now);
  return inputs.ok ? { ok: true as const, value: buildBoard(inputs.value, now, boardMe(dir, readers.runner)) } : inputs;
}

describe("loadBoardInputs (real git)", () => {
  let repo: TestRepo;
  let worktree: string;

  beforeAll(() => {
    repo = repoWithOrigin("spec-board-inputs-");
    repo.write("docs/specs/a/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1 — One → `phases/phase-1-one.md`\n");
    repo.write("docs/specs/_backlog/idea.md", "---\ntitle: An idea\n---\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
    worktree = join(repo.root, "wt");
    repo.git("worktree", "add", "-q", "-b", "wt", worktree);
    repo.write("../wt/docs/specs/a/progress.md", "- [x] Phase 1 — One → `phases/phase-1-one.md`\n");
  });

  afterAll(() => repo.cleanup());

  test("loads claims with their status and scans a claimed worktree even with nothing to diff", async () => {
    const claimed = repo.addWorktree("claimed", "feat/claimed");
    const claim = { spec: "a", phase: "1", sessionId: "s1", workspace: realpathSync(claimed.dir), claimedAt: "t" };
    holdInHub(gitAt(repo.dir, isolatedRunner), claim);
    try {
      const inputs = await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, runners);
      if (!inputs.ok) throw new Error(inputs.reason);
      expect(inputs.value.claims).toEqual([{ claim, status: "unknown" }]);
      expect(inputs.value.workspaces.map((workspace) => workspace.path)).toContain(realpathSync(claimed.dir));
    } finally {
      forgetClaims(gitAt(repo.dir, isolatedRunner));
      repo.git("worktree", "remove", "--force", claimed.dir);
    }
  });

  test("adds other machines' claims from origin, skips refs that mirror a local claim, and --local skips origin", async () => {
    const mine = { spec: "a", phase: "1", sessionId: "s1", workspace: realpathSync(repo.dir), claimedAt: "t" };
    const desktop = gitAt(repo.clone("desktop-board").dir, isolatedRunner);
    const theirs = { spec: "a", phase: "2", sessionId: "s1", workspace: "/Users/taras/crm", claimedAt: "t" };
    pushClaim(desktop, { claim: mine, holder: { user: "spec-tests", host: hostname() } }, { kind: "absent" });
    pushClaim(desktop, { claim: theirs, holder: { user: "Taras", host: "desktop" } }, { kind: "absent" });
    try {
      const inputs = await loadAfterRound(repo.dir, { local: false, readNow: "own" }, { ...runners, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]) });
      if (!inputs.ok) throw new Error(inputs.reason);
      expect(inputs.value.claims.filter((held) => held.status === "remote")).toEqual([{ claim: theirs, status: "remote", holder: { user: "Taras", host: "desktop" } }]);
      const local = await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, runners);
      expect(local.ok && local.value.claims.map((held) => held.status)).toEqual(["unknown"]);
    } finally {
      forgetClaims(gitAt(repo.dir, isolatedRunner));
      for (const ref of ["refs/spec-claims/a/1", "refs/spec-claims/a/2"]) repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
    }
  });

  test("worktreePaths lists every worktree, including a clean one the workspace scan leaves out", async () => {
    const clean = repo.addWorktree("clean", "feat/clean");
    try {
      const inputs = await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, runners);
      if (!inputs.ok) throw new Error(inputs.reason);
      expect(inputs.value.worktreePaths.toSorted()).toEqual([realpathSync(repo.dir), realpathSync(worktree), realpathSync(clean.dir)].toSorted());
      expect(inputs.value.workspaces.map((workspace) => workspace.path)).not.toContain(realpathSync(clean.dir));
    } finally {
      repo.git("worktree", "remove", "--force", clean.dir);
    }
  });

  test("reads the same base from the main checkout and from a worktree with local edits", async () => {
    const fromMain = await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, runners);
    const fromWorktree = await loadBoardInputs(worktree, { local: true, readNow: "own" }, runners);
    if (!fromMain.ok || !fromWorktree.ok) throw new Error(JSON.stringify([fromMain, fromWorktree]));

    expect(fromMain.value.repo).toBe("work");
    expect(fromWorktree.value.repo).toBe("work");
    expect(fromWorktree.value.base).toEqual(fromMain.value.base);
    expect(fromWorktree.value.states.get("a")?.phases[0]?.done).toBe(false);
    expect(fromMain.value.backlogCount).toBe(1);
  });
});

describe("repoName", () => {
  test("names the repo from its common dir, for a normal clone and for a bare one", () => {
    expect(repoName("/Users/a/IdeaProjects/crm/.git")).toBe("crm");
    expect(repoName("/Users/a/repos/crm.git")).toBe("crm");
  });
});

describe("loadBoard with worktrees (real git)", () => {
  let repo: TestRepo;
  let fromMain: string;
  let fromWorktree: string;
  const phaseFile = (needs: string, ticked: boolean) => `---\nneeds: [${needs}]\n---\n## Deliverables\n- [${ticked ? "x" : " "}] item\n`;
  const progress = (ticks: boolean[]) => ticks.map((done, index) => `- [${done ? "x" : " "}] Phase ${index + 1} — P${index + 1} → \`phases/phase-${index + 1}.md\`\n`).join("");
  const render = async (dir: string) => {
    const board = await loadBoard(dir, { local: true, readNow: "own" }, runners, NOW);
    if (!board.ok) throw new Error(board.reason);
    return renderBoard(board.value);
  };

  beforeAll(async () => {
    repo = repoWithOrigin("spec-board-overlay-");
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/alpha/progress.md", progress([true, false, false]));
    repo.write("docs/specs/alpha/phases/phase-1.md", phaseFile("", true));
    repo.write("docs/specs/alpha/phases/phase-2.md", phaseFile("1", false));
    repo.write("docs/specs/alpha/phases/phase-3.md", phaseFile("2", false));
    repo.commitAll("alpha");
    repo.git("push", "-q", "origin", "main");

    const ticking = repo.addWorktree("alpha-2", "feat/alpha-2");
    ticking.write("docs/specs/alpha/progress.md", progress([true, true, false]));
    ticking.write("docs/specs/alpha/phases/phase-2.md", phaseFile("1", true));
    ticking.commitAll("alpha phase 2");
    const fresh = repo.addWorktree("fresh", "feat/fresh");
    fresh.write("docs/specs/fresh/CLAUDE.md", "---\nstatus: active\n---\n");
    fresh.write("docs/specs/fresh/progress.md", progress([false]));
    fresh.write("docs/specs/fresh/phases/phase-1.md", phaseFile("", false));
    fresh.write("docs/specs/fresh/reviews/2026-10-01-panel.md", "# panel\n");
    fresh.commitAll("fresh spec");

    fromMain = await render(repo.dir);
    fromWorktree = await render(ticking.dir);
  });

  afterAll(() => repo.cleanup());

  test("shows branch ticks in flight, their dependents ready there, and branch-only specs", () => {
    expect(fromMain).toMatch(/alpha · 2 +alpha-2 +— +— +ticked on branch, not merged/);
    expect(fromMain).toMatch(/alpha · 3 +code +\/spec execute +in alpha-2 \(needs 2, ticked there\)/);
    expect(fromMain).toMatch(/fresh · 1 +code +\/spec execute +only on feat\/fresh/);
  });

  test("joins the worktree's PR and live session onto its in-flight row", async () => {
    const claude = createTree("spec-board-claude-");
    const cwd = join(repo.root, "alpha-2", "skills");
    mkdirSync(cwd, { recursive: true });
    const session = { pid: process.pid, sessionId: "s1", cwd, procStart: "start", status: "idle", updatedAt: NOW.getTime() - 3 * 3_600_000 };
    claude.write(`sessions/${process.pid}.json`, JSON.stringify(session));
    const openPr = { number: 881, headRefName: "feat/alpha-2", isDraft: false, url: "u", statusCheckRollup: [{ __typename: "CheckRun", name: "ci", status: "COMPLETED", conclusion: "FAILURE", startedAt: "t" }] };
    const asyncRunner = cannedGh(isolatedAsyncRunner, [
      [["gh", "pr", "list", "--state", "open"], { stdout: JSON.stringify([openPr]) }],
      [["gh", "pr", "list", "--state", "all"], { stdout: "[]" }],
    ]);
    const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
    try {
      const board = await loadBoard(repo.dir, { local: false, readNow: "own" }, { runner, asyncRunner, claudeHome: claude.root }, NOW);
      if (!board.ok) throw new Error(board.reason);
      expect(renderBoard(board.value)).toMatch(/alpha · 2 +alpha-2 +idle 3h +#881 ✗ 1 +fix CI/);
      expect(board.value.lanes.needsYou[0]).toEqual({ kind: "fix", spec: "alpha", phase: "2", pr: 881, failing: 1 });
    } finally {
      claude.cleanup();
    }
  });

  test("the board knows me by the configured git name, offline too", async () => {
    const board = await loadBoard(repo.dir, { local: true, readNow: "own" }, runners, NOW);
    expect(board.ok && board.value.me).toBe("spec-tests");
  });

  test("with no configured git name the board has no me, not a name guessed from the OS account", async () => {
    const board = await loadBoard(repo.dir, { local: true, readNow: "own" }, { ...runners, runner: anonymousRunner }, NOW);
    if (!board.ok) throw new Error(board.reason);
    expect(board.value).not.toHaveProperty("me");
  });

  test("gh and session failures leave ? and unknown cells and say why in the footer", async () => {
    const asyncRunner = cannedGh(isolatedAsyncRunner, [[["gh"], { code: 1, stderr: "gh: not logged in" }]]);
    const board = await loadBoard(repo.dir, { local: false, readNow: "own" }, { runner: isolatedRunner, asyncRunner, claudeHome: "/no/claude/home" }, NOW);
    if (!board.ok) throw new Error(board.reason);
    const output = renderBoard(board.value);
    expect(output).toMatch(/alpha · 2 +alpha-2 +unknown +\? +ticked on branch, not merged/);
    expect(output).toContain("PRs unavailable: gh: not logged in");
    expect(output).toContain("sessions unavailable: no /no/claude/home/sessions");
  });

  test("prints the same board from the main checkout and from a worktree, except ◀ here", () => {
    const normalized = (text: string) => text.replace(" ◀ here", "").replace(/ +/g, " ");
    expect(fromWorktree).toContain("alpha-2 ◀ here");
    expect(fromMain).not.toContain("◀ here");
    expect(normalized(fromWorktree)).toBe(normalized(fromMain));
  });
});

describe("board load on a joined spec (real git)", () => {
  test("everything comes from the last round, and only a session that may write records a merged PR", async () => {
    const repo = joinedRepo("spec-board-pr-sync-");
    try {
      await checkJoinedBoardReads(repo);
    } finally {
      repo.cleanup();
    }
  }, 30_000);
});

describe("session documents in the board's inputs (real git)", () => {

  test("a registered session is read from the record, with this machine's name; a week-old one is not", async () => {
    const repo = joinedRepo("spec-board-sessions-");
    try {
      const deps = (id: string, at: string) => ({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => new Date(at) });
      await sessionCommand(repo.dir, ["register", "review", "alpha"], deps("fresh", NOW.toISOString()));
      await sessionCommand(repo.dir, ["register", "review", "alpha"], deps("old", new Date(NOW.getTime() - 8 * 24 * 60 * 60_000).toISOString()));
      const inputs = await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, runners, NOW);
      if (!inputs.ok) throw new Error(inputs.reason);
      expect(inputs.value.sessionDocs.map((doc) => [doc.ref.id, doc.mode, doc.spec])).toEqual([["fresh", "review", "alpha"]]);
      expect(inputs.value.thisHost).not.toBe("");
    } finally {
      repo.cleanup();
    }
  }, 60_000);
});
