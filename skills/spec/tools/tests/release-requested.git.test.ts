import { recordPortsOf } from "../sync/write-ports";
import { crewBoards } from "../commands/crew/observe-board";
import { tickCrew } from "../commands/crew/tick-crew";
import type { Runner } from "../core/run";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { phaseDocPath, questionDocPath } from "../plan/kinds";
import { questionDoc } from "./record-factories";
import { inWork, releaseCrews, sealedPhases, SITTER } from "./release-crew";

const LONG = 120_000;

describe("one request ships what is finished (real git)", () => {
  let repo: TestRepo;
  let crews: ReturnType<typeof releaseCrews>;
  beforeAll(() => {
    repo = repoWithOrigin("release-requested-");
    crews = releaseCrews(repo, isolatedRunner);
  });
  afterAll(() => repo.cleanup());

  test("asked while a worker runs: it finishes, one PR opens, merges elsewhere, and a second clone goes on to a second release", async () => {
    const crew = await crews.crewOn("whole", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 2 } });
    const { work, github, launched } = crew;
    const here = crew.at(repo);
    here.run();
    // Main took the number of a file born on the lane, so the lane's merge renames it.
    const lane = work.lane("A");
    work.commit(lane, "src/whole/0012.sql", "create table food;\n");
    work.commit(repo, "src/whole/0012-main.sql");
    repo.git("push", "-q", "origin", "main");
    lane.git("fetch", "-q", "origin");
    lane.git("merge", "-q", "--no-commit", "--no-ff", "origin/main");
    lane.git("mv", "src/whole/0012.sql", "src/whole/0013.sql");
    lane.commitAll("merge main, which took 0012");
    const rename = lane.git("rev-parse", "HEAD").slice(0, 12);
    await crew.finish("A", "1.1");
    await crew.finish("C", "3.1");
    work.lane("B");
    const first = await inWork(work, "C", "3", () => here.release());
    expect(first).toContain("phase 3");
    expect(first).toContain("phase 1 ready");
    expect(crew.release()).toMatchObject({ finish: ["3"] });
    expect(await inWork(work, "C", "3", () => here.tick())).not.toContain("crew launch babysit");
    expect(launched).toEqual([]);
    expect(crew.spec().layout).toBe(4);

    await crew.finish("C", "3.2");
    const ready = await here.tick();
    expect(ready).toContain("crew launch babysit whole default");
    expect(launched).toEqual([]);
    expect(sealedPhases(crew)).toEqual(["1", "3"]);
    expect(crew.spec().layout).toBe(6);

    // A fix before the PR exists moves the branch and keeps the seal.
    const tree = crew.sitterTree();
    expect(await crew.fix(tree, "src/whole/fix.ts", crew.boardAway)).toContain("pushed");
    // Until the board knows whose push that was, nothing is opened, dropped or launched.
    expect(await crew.open(tree)).toContain("it is sent by itself, then check again");
    expect(await here.release()).toContain("Waiting for a push that this machine hasn't put on the board yet");
    expect(github.pulls).toEqual([]);
    await crew.sendWhatWaits();
    expect(await here.tick()).toContain("crew launch babysit whole default");
    expect(await crew.open(tree)).toContain("PR: #42 opened ready");
    expect(await here.release()).toContain("#42");
    expect(github.pulls).toHaveLength(1);
    expect(crew.named(0)).toEqual(["1", "3"]);
    expect(github.pulls[0]?.body).toMatch(new RegExp(`Merge ${rename} .*\\n- .src/whole/0012\\.sql`));
    expect(crew.pr().delivery).toMatchObject({ number: 42, phases: [{ id: "1" }, { id: "3" }] });
    expect(crew.release()?.pr).toBe(42);

    // An empty crew waits for this PR also without a label on it.
    await here.tick();
    expect(await here.quiet()).toBe("heartbeat");
    // "Update branch" on github.com, then a squash.
    work.commit(tree, "src/whole/updated.ts");
    tree.git("push", "-q", "origin", "HEAD");
    const before = await crewBoards(here.root, here.deps).world("whole");
    if (!before.ok) throw Error(before.reason);
    const cut = crew.spec().specBranch;
    github.squash(42);
    const offline = { code: 1, stdout: "", stderr: "connection lost" };
    const runner: Runner = { run(argv, options) {
      if (argv[0] === "gh" && argv[2] === "view" && argv[3] === work.branch) return offline;
      return crew.boardAway.run(argv, options);
    } };
    const failed = await tickCrew(here.root, ["--spec", "whole"], here.crews, { ...here.deps, runner }, { world: async () => before });
    expect(failed).not.toContain("The next branch is ready");
    expect(failed).toContain("PR #42");
    expect(failed).toContain("not recorded");
    expect(crew.spec().specBranch).toEqual(cut);
    expect(crew.release()?.pr).toBe(42);
    expect(launched).toEqual([]);

    expect(await here.wait()).toMatch(/^(PR #42 review|whole PR default) changed$/);

    const blocked = await tickCrew(here.root, ["--spec", "whole"], here.crews, { ...here.deps,
      asyncRunner: { run: async (argv, options) => argv[0] === "gh" && argv[2] === "list" ? offline : here.deps.asyncRunner.run(argv, options) },
    }, { world: async () => crew.spec().specBranch ? before : { ok: false, reason: "refresh unavailable" } });
    expect(crew.pr().state).toBe("merged");
    expect(crew.spec().specBranch).toBeUndefined();
    expect(blocked).toContain("refresh unavailable");
    expect(blocked).toContain("cannot verify open PRs");
    expect(blocked).not.toContain("The next branch is ready");
    expect(launched).toEqual([]);
    const args = { spec: "whole", task: "2.1", phase: "2", evidence: "a".repeat(40) + " on origin/feat/whole-pr-b", tree: "B", at: "2026-12-31T00:00:00Z" };
    const pending = { command: "tick", args, marker: "late", id: 38, commonDir: here.crews.commonDir, madeAt: 0, held: false, problem: "remote offline" };
    const waiting = await tickCrew(here.root, ["--spec", "whole"], here.crews, { ...here.deps, seams: { recordPorts(git) {
      const ports = recordPortsOf(git, {})!;
      return { ...ports, changes: { ...ports.changes!, waiting: () => ({ ok: true, value: [pending] }),
        letLeave: async selected => [pending].filter(selected) } };
    } } });
    expect(waiting).toMatch(/#38.*2\.1.*remote offline.*crew tick/);
    expect(waiting).not.toContain("The next branch is ready");
    expect(crew.release()?.pr).toBe(42);
    expect(launched).toEqual([]);
    // GitHub deletes the merged branch, and this machine is gone with every folder of the crew.
    repo.git("push", "-q", "origin", "--delete", work.branch);
    const there = crew.at(crew.anotherMachine(), "22222222-2222-3333-4444-555555555555");
    expect(await there.start()).toContain("Crew: started");
    const merged = await there.tick();
    expect(merged).toContain("PR #42 merged phases 1, 3");
    expect(crew.release()).toBeUndefined();
    expect(work.phase("1").merges).toMatchObject([{ number: 42 }]);
    expect(work.phase("2").merges).toBeUndefined();
    expect(launched).toEqual(["2"]);
    const next = crew.pr().branch;
    expect(next).toStartWith("crew/whole-");

    await work.takeIn("B");
    await crew.finish("B", "2.1");
    there.run();
    expect(await there.release()).toContain("phase 2");
    expect(crew.release()?.sealed).toMatchObject({ branch: next, phases: [{ id: "2" }] });
    expect(await crew.open(crew.treeOn(next))).toContain("PR: #43 opened ready");
    expect(crew.named(1)).toEqual(["2"]);
    github.squash(43);
    expect(await there.tick()).toContain("Nothing is left to continue");
    expect(crew.release()).toBeUndefined();
    expect(work.phase("2").merges).toMatchObject([{ number: 43 }]);
  }, LONG);

  test("only a half-finished phase that is already on the branch goes on first, its question is named, and a half-built lane stays out", async () => {
    const crew = await crews.crewOn("partial", { A: { 1: 1 }, B: { 2: 2 }, C: { 3: 2 }, D: { 4: 1 } });
    const { work, github, launched } = crew;
    const here = crew.at(repo);
    here.run();
    await crew.finish("A", "1.1");
    await crew.finish("B", "2.1");
    await work.build("C", "3.1");
    expect(await here.release()).toContain("phase 2 is finished first");
    // It can't start yet: the overseer reads what it waits for, and nothing else starts instead.
    await work.write([{ op: "update", path: phaseDocPath("partial", "2"), patch: { needs: ["4"] } }]);
    expect(await here.tick()).toContain("needs phase 2, which can't start: phase 2 needs 4");
    await work.write([{ op: "update", path: phaseDocPath("partial", "2"), patch: { needs: [] } }, { op: "create", path: questionDocPath("partial", "q1"), doc: { ...questionDoc({ about: "partial#2", question: "Which currency?" }) } }]);
    expect(await here.tick()).toContain('waits for you: phase 2: it waits for an answer to "Which currency?"');
    expect(launched).toEqual([]);
    await work.write([{ op: "delete", path: questionDocPath("partial", "q1") }]);
    const answered = await here.tick();
    expect(answered).toContain("phase 1 ready. Waiting for phase 2 to be finished on the branch");
    // Its edges changed on the way, so the overseer reads the phase once, as for any plan change.
    await here.tick("--inspected", /--inspected (\w+)/.exec(answered)?.[1] ?? "");
    expect(launched).toEqual(["2"]);

    await crew.finish("B", "2.2");
    const sealed = await here.tick();
    expect(sealed).toContain("Phases 3, 4 stay out, and their work is kept");
    expect(sealed).toContain("one PR for phases 1, 2");
    const tree = crew.sitterTree();
    await crew.open(tree);
    github.ci(42, "FAILURE");
    expect(await work.holding(tree, SITTER, () => here.tick())).toContain("PR #42 covers phases 1, 2. Waiting for the PR's worker");
    const red = await here.tick();
    expect(red).toContain("PR #42: nobody is on it → crew launch babysit partial default");
    expect(red).toContain("partial 4 held · it waits for PR #42 (phases 1, 2)");
    expect(launched).toEqual(["2"]);

    github.squash(42);
    expect(await here.tick()).toContain("PR #42 merged phases 1, 2");
    expect(launched.toSorted()).toEqual(["2", "3", "4"]);
    // The half-built lane takes the new branch in, and its worker finishes there.
    expect(await work.takeIn("C")).not.toMatch(/refused|conflicts/);
    await crew.finish("C", "3.2");
    here.run();
    expect(await here.release()).toContain("one PR for phase 3");
    expect(await crew.open(crew.treeOn(crew.pr().branch))).toContain("PR: #43 opened ready");
    github.squash(43);
    expect(await here.tick()).toContain("PR #43 merged phase 3");
    here.run();
    expect(await here.release()).toContain("everything completed so far has already shipped");
    expect(crew.release()).toBeUndefined();
    expect(github.pulls).toHaveLength(2);
  }, LONG);

  test("a branch that moved before the create opens nothing, a lost reply opens no second PR, and a closed PR makes room for the next", async () => {
    const crew = await crews.crewOn("moved", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 1 } });
    const { work, github, launched } = crew;
    const here = crew.at(repo);
    here.run();
    await crew.finish("A", "1.1");
    expect(await here.release()).toContain("crew launch babysit moved default");
    // Someone gets past the hold after the seal: phase 2 is finished and merged back by an older plugin.
    const sealed = crew.release()?.sealed;
    await crew.withoutHold(() => crew.finish("B", "2.1"));
    const tree = crew.sitterTree();
    expect(await crew.open(tree)).toContain("nothing opened");
    expect(github.pulls).toEqual([]);
    expect(crew.release()).toMatchObject({ askedBy: "spec-tests" });
    expect(crew.release()?.sealed).toBeUndefined();

    expect(await here.tick()).toContain("crew launch babysit moved default");
    expect(sealedPhases(crew)).toEqual(["1", "2"]);
    expect(crew.release()?.sealed?.head).not.toBe(sealed?.head);
    github.control.loseCreate = true;
    expect(await crew.open(tree)).toContain("unexpected EOF");
    delete github.control.loseCreate;
    // GitHub is silent, so nothing is decided. Then the PR is found by its branch.
    github.control.down = true;
    expect(await here.tick()).toContain("Waiting for GitHub");
    expect(await here.release("--stop")).toContain("The request stays");
    delete github.control.down;
    expect(await here.tick()).toContain("PR #42 carries phases 1, 2");
    expect(crew.pr()).toMatchObject({ number: 42, delivery: { phases: [{ id: "1" }, { id: "2" }] } });
    expect(await here.release("--stop")).toContain("PR #42 is open");

    github.close(42);
    expect(await here.tick()).toContain("was closed without merging");
    expect(launched).toEqual([]);
    expect(await here.release("--stop")).toContain("goes on without PR #42");
    expect(crew.release()).toBeUndefined();
    expect(crew.pr("pr42")).toMatchObject({ number: 42, state: "closed", branch: work.branch });
    await here.tick();
    expect(launched).toEqual(["3"]);

    here.run();
    expect(await here.release()).toContain("crew launch babysit moved default");
    expect(await crew.open(crew.sitterTree())).toContain("PR: #43 opened ready");
    expect(crew.pr()).toMatchObject({ number: 43, state: "open" });
    expect(github.pulls).toHaveLength(2);
  }, LONG);
});
