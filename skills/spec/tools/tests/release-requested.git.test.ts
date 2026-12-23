import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { inWork, releaseCrews, sealedPhases } from "./release-crew";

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
    await crew.finish("A", "1.1");
    await crew.finish("C", "3.1");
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
    expect(await crew.fix(tree, "src/whole/fix.ts")).toContain("pushed");
    expect(await here.tick()).toContain("crew launch babysit whole default");
    expect(await crew.open(tree)).toContain("PR: #42 opened ready");
    expect(await here.release()).toContain("#42");
    expect(github.pulls).toHaveLength(1);
    expect(github.pulls[0]?.body).not.toContain("Phase 2");
    expect(crew.pr().delivery).toMatchObject({ number: 42, phases: [{ id: "1" }, { id: "3" }] });
    expect(crew.release()?.pr).toBe(42);

    // An empty crew waits for this PR also without a label on it.
    await here.tick();
    expect(await here.wait()).toBe("heartbeat");
    // "Update branch" on github.com, then a squash.
    work.commit(tree, "src/whole/updated.ts");
    tree.git("push", "-q", "origin", "HEAD");
    github.squash(42);
    expect(await here.wait()).toBe("PR #42 review changed");
    // This machine is gone.
    const second = repo.clone("whole-second");
    const there = crew.at(second, "22222222-2222-3333-4444-555555555555");
    expect(await there.start()).toContain("Crew: started");
    const merged = await there.tick();
    expect(merged).toContain("PR #42 merged phases 1, 3");
    expect(crew.release()).toBeUndefined();
    expect(work.phase("1").merges).toMatchObject([{ number: 42 }]);
    expect(work.phase("2").merges).toBeUndefined();
    expect(launched).toEqual(["2"]);
    const next = crew.pr().branch;
    expect(next).toStartWith("crew/whole-");

    await crew.finish("B", "2.1");
    there.run();
    expect(await there.release()).toContain("phase 2");
    expect(crew.release()?.sealed).toMatchObject({ branch: next, phases: [{ id: "2" }] });
    repo.git("fetch", "-q", "origin");
    const nextTree = repo.addWorktree("whole-next", next);
    nextTree.git("reset", "-q", "--hard", `origin/${next}`);
    expect(await crew.open(nextTree)).toContain("PR: #43 opened ready");
    github.squash(43);
    expect(await there.tick()).toContain("Nothing is left to continue");
    expect(crew.release()).toBeUndefined();
    expect(work.phase("2").merges).toMatchObject([{ number: 43 }]);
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
