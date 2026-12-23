import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { crewStart } from "../commands/crew/overseer";
import { crewRelease } from "../commands/crew/release";
import { crewTick } from "../commands/crew/tick";
import { prOpen } from "../commands/pr/open";
import { pushCommand } from "../commands/push";
import type { CrewDeps } from "../crew/deps";
import { controllerToken, newRunFile } from "../crew/run-state";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { prDocPath, specDocPath } from "../plan/kinds";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { fakeGithub } from "./fake-github";
import { liveSession } from "./factories";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { releaseSpec, SESSION, type Lanes, type ReleaseSpec } from "./release-repo";
import { withSettings } from "./tree";

const LONG = 120_000;
const SITTER = prClaimId("default");

describe("one request ships what is finished (real git)", () => {
  let repo: TestRepo;
  let claudeHome: string;
  beforeAll(() => {
    repo = repoWithOrigin("release-requested-");
    claudeHome = join(repo.root, "claude");
    mkdirSync(join(claudeHome, "sessions"), { recursive: true });
    withSettings(repo);
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo.cleanup());

  async function crewOn(spec: string, lanes: Lanes) {
    const work = await releaseSpec(repo, isolatedRunner, spec, lanes);
    await work.write([["default", work.branch], ...Object.keys(lanes).map((group) => [group, `feat/${spec}-pr-${group.toLowerCase()}`])]
      .map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath(spec, group), doc: { group, branch, state: "not-opened" } })));
    const github = fakeGithub(repo, isolatedRunner);
    const launched: string[] = [];
    const at = (tree: WorkingCopy, session = SESSION) => {
      const root = realpathSync(tree.dir);
      const file = join(root, `.git/spec-board/crew/run-${spec}.md`);
      const deps: CrewDeps = crewDepsOn(github.runner, { env: { CLAUDE_CODE_SESSION_ID: session }, now: work.deps.now, claudeHome, asyncRunner: github.asyncRunner, sessions: [liveSession({ sessionId: session, cwd: root, status: "busy" })] });
      const control = () => ["--spec", spec, "--controller", controllerToken(readFileSync(file, "utf8"))];
      return {
        run: () => tree.write(`.git/spec-board/crew/run-${spec}.md`, newRunFile({ spec, overseer: session, runner: "spec-tests", started: "then", caps: { workers: 2, babysitters: 1 } })),
        start: () => crewStart(root, ["--spec", spec], deps),
        release: (...args: string[]) => crewRelease(root, [...control(), ...args], deps),
        tick: () => crewTick(root, control(), deps, { launch: async ({ target }) => {
          launched.push(target);
          return { text: `Launched: ${spec} execute ${target}`, launched: { id: `n${launched.length}`, title: `${spec} execute ${target}`, at: "t" } };
        } }),
      };
    };
    const doc = <T>(path: string): T => {
      repo.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/test-record");
      return JSON.parse(repo.git("show", `refs/test-record:${path}`)) as T;
    };
    const tip = (branch = work.branch) => repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";
    const sitterTree = () => {
      const tree = work.shared();
      tree.git("fetch", "-q", "origin");
      tree.git("reset", "-q", "--hard", `origin/${work.branch}`);
      return tree;
    };
    return {
      work, github, launched, at, tip, sitterTree,
      release: () => doc<SpecDoc>(specDocPath(spec)).release,
      spec: () => doc<SpecDoc>(specDocPath(spec)),
      pr: (group = "default") => doc<PrDoc>(prDocPath(spec, group)),
      // As an older plugin acts, which doesn't know the request.
      withoutHold: async (act: () => Promise<unknown>) => {
        const { release } = doc<SpecDoc>(specDocPath(spec));
        await work.write([{ op: "update", path: specDocPath(spec), patch: { release: null } }]);
        await act();
        await work.write([{ op: "update", path: specDocPath(spec), patch: { release } }]);
      },
      finish: async (group: string, task: string) => { await work.build(group, task); await work.mergeBack(group, task.split(".")[0] ?? ""); },
      open: (tree: WorkingCopy) => work.holding(tree, SITTER, () => prOpen(tree.dir, [spec, "default"], { ...work.deps, runner: github.runner, clock: fakeClock() })),
      fix: (tree: WorkingCopy, path: string) => work.holding(tree, SITTER, () => { work.commit(tree, path); return pushCommand(tree.dir, [], { ...work.deps, runner: github.runner }); }),
    };
  }
  type Crew = Awaited<ReturnType<typeof crewOn>>;
  const inWork = (work: ReleaseSpec, group: string, phase: string, act: () => Promise<string>) => work.holding(work.lane(group), phase, act);
  const sealedPhases = (crew: Crew) => crew.release()?.sealed?.phases.map(({ id }) => id);

  test("asked while a worker runs: it finishes, one PR opens, merges elsewhere, and a second clone goes on to a second release", async () => {
    const crew = await crewOn("whole", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 2 } });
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

    // "Update branch" on github.com, then a squash. This machine is gone.
    work.commit(tree, "src/whole/updated.ts");
    tree.git("push", "-q", "origin", "HEAD");
    github.squash(42);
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
    const crew = await crewOn("moved", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 1 } });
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
