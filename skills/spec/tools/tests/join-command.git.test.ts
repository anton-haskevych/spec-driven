import { nothingHeard } from "./upkeep-project";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { joinCommand, type JoinDeps } from "../commands/join";
import type { Runner } from "../core/run";
import { gitAt } from "../core/git";
import { boardUpkeep } from "../plan/board-upkeep";
import { gitRecordPort } from "../record/ref";
import { heldPlans } from "../plan/upkeep-holders";
import { RECORD_REF } from "../record/layout";
import { bannerLine } from "../plan/banner";
import { SETTINGS_FILE as SETTINGS } from "../playbook/settings";
import { afterRound } from "./after-round";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { specFiles, SPEC } from "./join-fixtures";
import { BOARD_ON, checkAmbiguousCopies, mergedEdits, PHASES, SPEC_DIR, traceJoinReads, writeSpec } from "./join-read-fixture";

const NOW = new Date("2026-11-11T12:00:00Z");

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

  test.each(["main", "tree"])("a mixed plan in %s stays intact on both refs", async where => {
    const copy = where === "main" ? repo : repo.addWorktree("mixed", "mixed");
    copy.write(SPEC_DIR + "/progress.md", progressOnMain() + "\n- [ ] Collect approval\n");
    if (where === "main") {
      repo.commitAll("unlinked obligation");
      repo.git("push", "-q", "origin", "main");
    }
    const refs = () => repo.git("ls-remote", "origin", "main", RECORD_REF);
    const before = refs();
    const output = await joinIn(repo);
    expect(refs()).toBe(before);
    expect(output).toContain("progress.md");
    expect(output).toContain("Collect approval");
  });

  test("a frozen checklist cannot recreate a missing record", async () => {
    repo.write(SPEC_DIR + "/progress.md", bannerLine("2026-10-02") + "\n\n" + progressOnMain());
    repo.commitAll("frozen elsewhere");
    repo.git("push", "-q", "origin", "main");
    expect(await joinIn(repo)).toContain("unavailable");
    expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
  });

  test("a complete joined plan remains readable after tidy", async () => {
    await joinIn(repo);
    expect(await afterRound(repo.dir, joinCommand)(repo.dir, [SPEC, "--tidy"], deps())).toContain("tidied");
    const { traced, calls } = traceJoinReads(deps());
    const repeat = await joinCommand(repo.dir, [SPEC, "--tidy"], traced);
    expect(calls.filter(call => /worktree list|\bstatus\b|refs\/heads\/feat\//.test(call))).toEqual([]);
    expect(repeat).toContain("already tidy");
    expect(await joinIn(repo)).toBe("join: " + SPEC + " is already on the board");
    expect(recordLog()).toHaveLength(1);
  });

  test("upkeep sees dirty trees at main and a pushed plan on an unrelated branch", async () => {
    const tree = repo.addWorktree("dirty", "scratch");
    tree.write(SPEC_DIR + "/revision.json", "unfinished");
    const other = repo.clone("other");
    other.git("switch", "-c", "misc");
    other.write("nested/docs/specs/other/progress.md", "- [ ] Late");
    other.commitAll("other plan");
    other.git("push", "-q", "origin", "misc");
    const held = await heldPlans(gitAt(repo.dir, isolatedRunner), isolatedAsyncRunner, repo.git("rev-parse", "HEAD"));
    if (!held.ok) throw Error(held.reason);
    expect([...held.value.keys()].sort()).toEqual(["other", SPEC].sort());
  });

  const upkeep = (runner = isolatedRunner) => {
    const git = gitAt(repo.dir, runner);
    return boardUpkeep({ git, port: gitRecordPort(git)!, branch: "main", asyncRunner: isolatedAsyncRunner,
      now: () => NOW, authorized: () => true, ...nothingHeard });
  };

  test("whole plans and their banners land in two commits without touching the index", async () => {
    const other = "nested/docs/specs/zeta";
    repo.write(other + "/CLAUDE.md", "---\nstatus: draft\n---\n# Zeta");
    for (const [path, text] of specFiles(PHASES)) repo.write(other + "/" + path, text);
    repo.commitAll("zeta");
    repo.git("push", "-q", "origin", "main");
    repo.write("local.txt", "unpublished");
    repo.git("add", "local.txt");
    const index = repo.git("write-tree");
    const result = await upkeep();
    expect(result.moved).toEqual([SPEC, "zeta"]);
    expect(recordLog()).toHaveLength(1);
    expect(onRecord("cards/0/c2.json").coveredBy).toEqual(["zeta"]);
    const changed = repo.git("--git-dir", repo.origin, "diff", "--name-only", "main~", "main");
    expect(changed.split("\n")).toEqual([SPEC_DIR + "/progress.md", other + "/progress.md"]);
    expect(progressOnMain()).toContain(bannerLine("2026-11-11"));
    expect(repo.git("write-tree")).toBe(index);
  });

  test("a protected branch leaves one recoverable banner, a late change stays visible", async () => {
    const blocked: Runner = { run(argv, options) {
      if (argv[1] === "push" && argv.at(-1)?.endsWith(":refs/heads/main"))
        return { code: 1, stdout: "!\tHEAD:refs/heads/main\t[remote rejected] (protected)\n", stderr: "" };
      return isolatedRunner.run(argv, options);
    } };
    const first = await upkeep(blocked);
    expect(first.moved).toEqual([SPEC]);
    expect(first.pending.map(item => item.spec)).toEqual([SPEC]);
    const other = repo.clone("other");
    const path = SPEC_DIR + "/phases/phase-2.md";
    other.write(path, "- [ ] New late work\n");
    other.commitAll("late work");
    other.git("push", "-q", "origin", "main");
    expect((await upkeep()).pending[0]?.reason).toContain("phase-2.md");
    expect(progressOnMain()).not.toContain("On the board");
    other.write(path, specFiles(PHASES).get("phases/phase-2.md")!);
    other.commitAll("restore");
    other.git("push", "-q", "origin", "main");
    const recovered = await upkeep();
    expect(recovered.moved).toEqual([]);
    expect(recovered.finished).toEqual([SPEC]);
    expect(recovered.pending).toEqual([]);
    expect(progressOnMain()).toContain(bannerLine("2026-11-11"));
    expect((await upkeep()).moved).toEqual([]);
    expect(recordLog()).toHaveLength(1);
    expect(onRecord("cards/0/c1.json").coveredBy).toEqual([SPEC]);
  }, 15000);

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

  test("a tick made in a worktree is recorded as done with that tree's head", async () => {
    const tree = repo.addWorktree("pr-a", "feat/pr-a");
    mergedEdits(repo, tree);
    await checkAmbiguousCopies(repo, tree, () => joinIn(repo));
    const treeHead = tree.git("rev-parse", "HEAD");
    const { traced, wide } = traceJoinReads(deps());
    const output = await joinCommand(repo.dir, [SPEC], traced);
    expect(wide).toEqual([]);
    expect(output.split("\n")).toEqual([
      `join: phase 2: 2.2 done in tree pr-a and open on main; recorded as done (${treeHead.slice(0, 7)})`,
      expect.stringMatching(new RegExp(`^join: ${SPEC} is on the board \\(2 phases, 3 tasks, 1 worktree read\\)`)),
    ]);
    expect(onRecord(`specs/${SPEC}/phases/2.json`).tasks).toEqual([
      { id: "2.1", text: "Alpha", done: false },
      { id: "2.2", text: "Beta", done: true, evidence: "2026-11-11" },
    ]);
  });

  test("--from-tree adds this tree's ticks made after the join, matched by text, with its head", async () => {
    writeSpec(repo, BOARD_ON, [PHASES[0]!, { id: "2", tasks: [["Alpha", true], "Beta"] }]);
    repo.commitAll("tick Alpha");
    await joinIn(repo);
    expect(onRecord(`specs/${SPEC}/phases/2.json`).tasks[0]).toEqual({ id: "2.1", text: "Alpha", done: true, evidence: repo.git("rev-parse", "HEAD") });
    const tree = repo.addWorktree("pr-b", "feat/pr-b");
    writeSpec(tree, BOARD_ON, [PHASES[0]!, { id: "2", tasks: [["Alpha", true], ["Beta", true]] }]);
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
    stale.commitAll("stale checkout defaults on");
    other.write(SETTINGS, BOARD_ON.replace("record: on", "record: off"));
    other.commitAll("main turns it off");
    other.git("push", "-q", "origin", "main");

    const before = repo.git("ls-remote", "origin", "main", RECORD_REF);
    expect(await joinIn(stale)).toContain("board.record: off");
    expect(repo.git("ls-remote", "origin", "main", RECORD_REF)).toBe(before);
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
    expect(await joinIn(repo)).toContain("docs: branch");

    repo.git("remote", "set-url", "origin", join(repo.root, "gone.git"));
    expect(await joinIn(repo)).toStartWith("join: refused, nothing written. Can't reach origin (");
    repo.git("remote", "set-url", "origin", repo.origin);
    expect(repo.git("--git-dir", repo.origin, "for-each-ref", "refs/spec-board")).toBe("");
  });

  test("two clones joining at once leave one record", async () => {
    const a = repo.clone("a");
    const b = repo.clone("b");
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
