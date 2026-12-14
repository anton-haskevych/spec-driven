import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { joinCommand, type JoinDeps } from "../commands/join";
import type { Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { bannerLine } from "../plan/banner";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { specFiles, SPEC, type PhaseSpec } from "./join-fixtures";
import { managedJoinChecks } from "./managed-join-remote";
import { pairedPlanChecks } from "./paired-plan-remote";
import { nativeBoardChecks } from "./board-invocation-remote";
import { coordinationRequestChecks } from "./coordination-request-remote";
import { activePlanChecks } from "./active-plan-remote";
import { installedClaudeReview } from "./installed-claude-review-cases";
import { installedClaudeBoard } from "./installed-claude-board-cases";

const SETTINGS = "docs/specs/_playbook/settings.md";
const BOARD_ON = "---\ndocs: main\nboard:\n  record: on\n---\n";
const SPEC_DIR = `docs/specs/${SPEC}`;
const PHASES: PhaseSpec[] = [
  { id: "1", done: true, tasks: [["One", true]] },
  { id: "2", tasks: ["Alpha", "Beta"] },
];
const NOW = new Date("2026-11-11T12:00:00Z");

function writeSpec(copy: WorkingCopy, settings: string, phases: readonly PhaseSpec[] = PHASES): void {
  copy.write(SETTINGS, settings);
  copy.write(`${SPEC_DIR}/CLAUDE.md`, "---\nstatus: active\n---\n# Spec\n");
  for (const [path, text] of specFiles(phases)) copy.write(`${SPEC_DIR}/${path}`, text);
}

describe("spec.ts join (real git)", () => {
  let repo: TestRepo;
  const deps = (runner: Runner = isolatedRunner): JoinDeps => ({ runner, asyncRunner: isolatedAsyncRunner, now: () => NOW });
  const joinIn = (copy: WorkingCopy, runner?: Runner) => joinCommand(copy.dir, [SPEC], deps(runner));
  const onRecord = (path: string) => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${path}`));
  const recordLog = () => repo.git("--git-dir", repo.origin, "log", "--format=%s", RECORD_REF).split("\n");
  const progressOnMain = () => repo.git("--git-dir", repo.origin, "show", `main:${SPEC_DIR}/progress.md`);

  beforeEach(() => {
    repo = repoWithOrigin("spec-join-");
    writeSpec(repo, BOARD_ON);
    repo.write(`${SPEC_DIR}/ledger/INDEX.md`, "# Ledger Index (layout v1)\n");
    repo.commitAll("spec");
    repo.git("push", "-q", "origin", "main");
  });

  afterEach(() => repo.cleanup());

  managedJoinChecks(() => repo, deps());

  test("Claude invitation checks the paired SDK author and both grants before returning the Codex brief",
    () => installedClaudeReview(repo, isolatedRunner), 120_000);

  test("controlled SDK board join, edit, focus and end preserve attribution through the next Codex edit",
    () => installedClaudeBoard(repo, isolatedRunner), 300_000);

  test("Codex recovers an interrupted board end in a fresh approved turn without repeating the edit",
    () => installedClaudeBoard(repo, isolatedRunner, "interrupted"), 360_000);

  test("active Claude edits the joined plan without pulling the banner or changing local work",
    () => activePlanChecks(repo, isolatedRunner, "refresh"), 180_000);

  test("Claude joins and changes a field, Codex reads it, and a later plan edit invalidates the old field proposal",
    () => activePlanChecks(repo, isolatedRunner, "drift"), 180_000);

  test.each(["join", "lost"] as const)("active Claude join binds exact board and banner publication (%s)",
    mode => activePlanChecks(repo, isolatedRunner, mode), 180_000);

  test("active Claude plan edits need an exact native preview and independent approval", async () => {
    expect(await joinIn(repo)).toContain("is on the board");
    repo.git("merge", "-q", "--ff-only", repo.git("--git-dir", repo.origin, "rev-parse", "main"));
    await activePlanChecks(repo, isolatedRunner);
  }, 180_000);

  test("native board invocation joins and edits only after an immediate exact reply, then stale Claude sees the writer",
    () => nativeBoardChecks(repo, isolatedRunner), 180_000);

  test("private coordination request activates, rebinds, joins, edits tasks and dependencies, then ends before rollback",
    () => coordinationRequestChecks(repo, isolatedRunner), 300_000);

  test("private tidy after a completed standalone join binds its editor and exact held files",
    () => coordinationRequestChecks(repo, isolatedRunner, "tidy"), 310_000);

  test("private from-tree only imports approved ordinary ticks at the exact published branch and board", async () => {
    expect(await joinIn(repo)).toContain("is on the board");
    const branch = "feat/" + SPEC;
    repo.git("switch", "-q", "-c", branch);
    const path = SPEC_DIR + "/phases/phase-2.md";
    repo.write(path, repo.git("show", "HEAD:" + path).replace("[ ] Beta", "[x] Beta") + "\n");
    repo.commitAll("save a tick in this tree");
    repo.git("push", "-qu", "origin", branch);
    await coordinationRequestChecks(repo, isolatedRunner, "tree");
  }, 240_000);

  test("private phase-scoped task edits, moves and drops retain the selected identity across approval", async () => {
    writeSpec(repo, BOARD_ON, [{ id: "1", tasks: ["Alpha"] }, { id: "2", tasks: ["Alpha", "Beta"] }]);
    repo.commitAll("repeat task wording across phases");
    repo.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toContain("is on the board");
    repo.git("merge", "-q", "--ff-only", repo.git("--git-dir", repo.origin, "rev-parse", "main"));
    await coordinationRequestChecks(repo, isolatedRunner, "selectors");
  }, 300_000);

  test("private phase task batches preserve request order, one version and all-or-nothing approval", async () => {
    writeSpec(repo, BOARD_ON, [{ id: "1", tasks: ["Alpha"] }, { id: "2", tasks: [["Complete", true], "Beta"] },
      { id: "3", tasks: ["Gamma"] }]);
    repo.commitAll("publish all batch phases");
    repo.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toContain("is on the board");
    repo.git("merge", "-q", "--ff-only", repo.git("--git-dir", repo.origin, "rev-parse", "main"));
    await coordinationRequestChecks(repo, isolatedRunner, "batch");
  }, 300_000);

  test("private phase split binds every published part and preserves task identity and completed work", async () => {
    writeSpec(repo, BOARD_ON, [PHASES[0]!, { id: "2", tasks: [["Closed", true], "Alpha", "Beta", "Gamma"], edges: "needs: [1]" }]);
    repo.write(SPEC_DIR + "/phases/phase-2a-build.md", "# Phase 2a — Build\n");
    repo.write(SPEC_DIR + "/phases/phase-2b-review.md", "# Phase 2b — Review\n");
    repo.commitAll("publish both split files");
    repo.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toContain("is on the board");
    repo.git("merge", "-q", "--ff-only", repo.git("--git-dir", repo.origin, "rev-parse", "main"));
    await coordinationRequestChecks(repo, isolatedRunner, "split");
  }, 240_000);

  test("private phase add and set bind published prose, dependencies, held work and gate review", async () => {
    repo.write(SPEC_DIR + "/phases/phase-1a-review.md", "# Phase 1a — Review\n\nReview before delivery.\n");
    repo.commitAll("publish phase prose first");
    repo.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toContain("is on the board");
    repo.git("merge", "-q", "--ff-only", repo.git("--git-dir", repo.origin, "rev-parse", "main"));
    await coordinationRequestChecks(repo, isolatedRunner, "structure");
  }, 330_000);

  test.each(["claude", "codex"] as const)("%s joins from the approved revision and the other writer updates the plan",
    runtime => pairedPlanChecks(repo, isolatedRunner, isolatedAsyncRunner, runtime), 120_000);

  test("writes the spec and its phases in one record commit, then lands the banner on main", async () => {
    const head = repo.git("rev-parse", "HEAD");
    const output = await joinIn(repo);
    expect(output).toMatch(new RegExp(`^join: ${SPEC} is on the board \\(2 phases, 3 tasks, 0 worktrees read\\) · banner landed on main \\([0-9a-f]{7}\\)$`));
    expect(onRecord(`specs/${SPEC}/spec.json`)).toMatchObject({ name: SPEC, planVersion: 1, phases: ["1", "2"], joinedFrom: head, layout: 4, status: "active" });
    expect(onRecord(`specs/${SPEC}/phases/2.json`)).toMatchObject({ needs: ["1"], tasks: [{ id: "2.1", text: "Alpha", done: false }, { id: "2.2", text: "Beta", done: false }] });
    expect(recordLog()).toEqual([`record: join ${SPEC}`]);
    expect(progressOnMain()).toContain(bannerLine("2026-11-11"));
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("a spec with more phases than one edit takes still joins whole", async () => {
    const phases: PhaseSpec[] = Array.from({ length: 60 }, (_, index) => ({ id: String(index + 1), edges: "needs: []", tasks: ["Task"] }));
    writeSpec(repo, BOARD_ON, phases);
    repo.commitAll("big spec");
    repo.git("push", "-q", "origin", "main");
    const output = await joinIn(repo);
    expect(output).toMatch(new RegExp(`^join: ${SPEC} is on the board \\(60 phases, 60 tasks, 0 worktrees read\\)`));
    expect(onRecord(`specs/${SPEC}/phases/60.json`)).toMatchObject({ tasks: [{ id: "60.1", text: "Task" }] });
  });

  test("the spec's fields and its merged PR come over from main's files", async () => {
    repo.write(`${SPEC_DIR}/CLAUDE.md`, "---\nstatus: active\nowner: Taras\nfocus: must\nship: auto\npriority: p1\ndue: 2026-12-01\n---\n# Spec\n");
    repo.write(`${SPEC_DIR}/pr-opening.md`, "# PR\n\n## Spec state\n\nPR #37 merged 2026-11-10 as 9392c3f (squash).\n");
    repo.commitAll("fields");
    repo.git("push", "-q", "origin", "main");
    await joinIn(repo);
    expect(onRecord(`specs/${SPEC}/spec.json`)).toMatchObject({ layout: 4, status: "active", owner: "Taras", focus: "must", ship: "auto" });
    expect(onRecord(`specs/${SPEC}/prs/default.json`)).toEqual({ group: "default", branch: `feat/${SPEC}`, state: "merged", number: 37, mergedAt: "2026-11-10", mergedSha: "9392c3f", method: "squash" });
    expect(onRecord("cards/0/c1.json")).toMatchObject({ title: "Spec", commitment: "asked", priority: "p1", due: "2026-12-01", coveredBy: [SPEC] });
    expect(onRecord("sources/c1/a.json")).toMatchObject({ role: "origin", app: "spec", quote: "Spec", ref: `spec:${SPEC}` });
  });

  test("a phase's in-flight note comes over as its hand-off note, and its parks as questions", async () => {
    repo.write(`${SPEC_DIR}/in-flight/phase-2.md`, "# In-flight — phase 2\n\nPick up at Beta.\n\n## Needs you\n- Parked 2026-11-10T09:00:00Z: Ship Beta today? · recommend: yes\n");
    repo.commitAll("note");
    repo.git("push", "-q", "origin", "main");
    await joinIn(repo);
    expect(onRecord(`specs/${SPEC}/phases/2.json`).handoff).toEqual({ at: "2026-11-11T12:00:00+00:00", by: "unknown", note: "# In-flight — phase 2\n\nPick up at Beta.\n" });
    expect(onRecord(`specs/${SPEC}/questions/q1.json`)).toEqual({ id: "q1", about: `${SPEC}#2`, kind: "question", askedAt: "2026-11-10T09:00:00Z", askedBy: "unknown", question: "Ship Beta today?", recommend: "yes" });
  });

  test("a tick made in a worktree is recorded as done with that tree's head", async () => {
    const tree = repo.addWorktree("pr-a", "feat/pr-a");
    writeSpec(tree, BOARD_ON, [PHASES[0] as PhaseSpec, { id: "2", tasks: [["Alpha", true], "Beta"] }]);
    tree.commitAll("tick Alpha");
    const treeHead = tree.git("rev-parse", "HEAD");

    const output = await joinIn(repo);
    expect(output.split("\n")).toEqual([
      `join: phase 2: 2.1 done in tree pr-a and open on main; recorded as done (${treeHead.slice(0, 7)})`,
      expect.stringMatching(new RegExp(`^join: ${SPEC} is on the board \\(2 phases, 3 tasks, 1 worktree read\\)`)),
    ]);
    expect(onRecord(`specs/${SPEC}/phases/2.json`).tasks[0]).toEqual({ id: "2.1", text: "Alpha", done: true, evidence: treeHead });
  });

  test("--from-tree adds this tree's ticks made after the join, matched by text, with its head", async () => {
    await joinIn(repo);
    const tree = repo.addWorktree("pr-b", "feat/pr-b");
    writeSpec(tree, BOARD_ON, [PHASES[0] as PhaseSpec, { id: "2", tasks: ["Alpha", ["Beta", true]] }]);
    tree.commitAll("tick Beta");
    const treeHead = tree.git("rev-parse", "HEAD");

    expect(await joinCommand(tree.dir, [SPEC, "--from-tree"], deps())).toBe(`join: recorded 1 tick from tree pr-b (2.2) at ${treeHead.slice(0, 7)}`);
    expect(onRecord(`specs/${SPEC}/phases/2.json`).tasks[1]).toMatchObject({ id: "2.2", done: true, evidence: treeHead, doneIn: "pr-b" });
    expect(await joinCommand(tree.dir, [SPEC, "--from-tree"], deps())).toBe("join: nothing in tree pr-b is ahead of the board");
  });

  test("a second run says already on the board and lands a missing banner", async () => {
    await joinIn(repo);
    repo.git("pull", "-q", "--no-rebase", "origin", "main");
    writeSpec(repo, BOARD_ON);
    repo.commitAll("someone drops the banner");
    repo.git("push", "-q", "origin", "main");

    expect(await joinIn(repo)).toMatch(new RegExp(`^join: ${SPEC} is already on the board · banner landed on main \\([0-9a-f]{7}\\)$`));
    expect(progressOnMain()).toContain(bannerLine("2026-11-11"));
    expect(await joinIn(repo)).toBe(`join: ${SPEC} is already on the board`);
    expect(recordLog()).toEqual([`record: join ${SPEC}`]);
  });

  test("the setting is read from the default branch, not the checkout", async () => {
    const stale = repo.clone("stale");
    const other = repo.clone("other");
    writeSpec(stale, "---\ndocs: main\n---\n");
    stale.commitAll("stale checkout says off");
    other.write(SETTINGS, BOARD_ON.replace("record: on", "record: off"));
    other.commitAll("main turns it off");
    other.git("push", "-q", "origin", "main");

    expect(await joinIn(stale)).toBe(`join: refused, nothing written. The board is off here: ${SETTINGS} on main doesn't say board.record: on.`);
    other.write(SETTINGS, BOARD_ON);
    other.commitAll("main turns it on");
    other.git("push", "-q", "origin", "main");
    expect(await joinIn(stale)).toStartWith(`join: ${SPEC} is on the board`);
  });

  test("refuses without docs: main and when origin can't be reached, writing nothing", async () => {
    const other = repo.clone("other");
    other.write(SETTINGS, "---\ndocs: branch\nboard: { record: on }\n---\n");
    other.commitAll("docs on branch");
    other.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toBe("join: refused, nothing written. The board needs docs: main in this version.");

    repo.git("remote", "set-url", "origin", join(repo.root, "gone.git"));
    expect(await joinIn(repo)).toStartWith("join: refused, nothing written. Can't reach origin (");
    repo.git("remote", "set-url", "origin", repo.origin);
    expect(repo.git("--git-dir", repo.origin, "for-each-ref", "refs/spec-board")).toBe("");
  });

  test("two clones joining at once leave one record", async () => {
    const a = repo.clone("a");
    const b = repo.clone("b");
    // Exercise the same join command in both clones, independent of the host CLI guard.
    const module = import.meta.resolve("../commands/join.ts");
    const joinOther = `import { joinCommand, systemJoinDeps } from ${JSON.stringify(module)}; console.log(await joinCommand(process.cwd(), Bun.argv.slice(1), { ...systemJoinDeps(), env: {} }))`;
    let raced = "";
    const racing: Runner = {
      run(argv, options) {
        if (!raced && argv[1] === "push" && argv.some((arg) => arg.endsWith(`:${RECORD_REF}`))) {
          const competitor = isolatedRunner.run([process.execPath, "-e", joinOther, SPEC], { cwd: a.dir });
          expect(competitor.code, competitor.stderr || competitor.stdout).toBe(0);
          raced = competitor.stdout.trim();
        }
        return isolatedRunner.run(argv, options);
      },
    };

    expect(await joinIn(b, racing)).toStartWith(`join: ${SPEC} is already on the board`);
    expect(raced).toStartWith(`join: ${SPEC} is on the board`);
    expect(recordLog()).toEqual([`record: join ${SPEC}`]);
  });
});
