import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { closeCheckReport } from "../commands/close-check";
import { continueCrew } from "../commands/crew/continue";
import { crewLaunch } from "../commands/crew/launch";
import { prMerge } from "../commands/pr/merge";
import { prOpen } from "../commands/pr/open";
import { pushCommand } from "../commands/push";
import type { Runner } from "../core/run";
import { controllerToken, newRunFile } from "../crew/run-state";
import { phaseDocPath, prDocPath, questionDocPath } from "../plan/kinds";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, workingCopy, type TestRepo } from "./git-repo";
import { ghPrViewJson } from "./pr-factories";
import { questionDoc } from "./record-factories";
import { releaseSpec, SESSION, type Lanes } from "./release-repo";
import { asyncStubRunner, routeGh, sequencedRunner } from "./stub-runner";
import { withSettings } from "./tree";

// One origin for the file; each case has its own spec, so its branches, lanes and board documents are its own.
describe("what the shared branch would ship (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = repoWithOrigin("release-contents-");
    withSettings(repo);
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo.cleanup());
  const start = (spec: string, lanes: Lanes, cut = {}) => releaseSpec(repo, isolatedRunner, spec, lanes, cut);
  const ids = (contents: Awaited<ReturnType<Awaited<ReturnType<typeof start>>["check"]>>) => (contents?.kind === "eligible" ? { ships: contents.phases.map(({ id }) => id), leftOut: contents.leftOut } : contents);

  test("two finished phases of five ship; a third in its own lane stays out, and blocks once it is merged back unfinished", async () => {
    const alpha = await start("two-of-five", { A: { 1: 1, 2: 1 }, B: { 3: 2 }, C: { 4: 1, 5: 1 } });
    const first = await alpha.build("A", "1.1");
    await alpha.mergeBack("A", "1");
    await alpha.build("A", "2.1");
    alpha.commit(alpha.lane("A"), "docs/specs/two-of-five/ledger/lesson.md");
    alpha.commit(alpha.lane("A"), "src/two-of-five/after-the-last-task.ts");
    await alpha.mergeBack("A", "2");

    expect(alpha.delivers()).toEqual(["src/two-of-five/1.1.ts", "src/two-of-five/2.1.ts", "src/two-of-five/after-the-last-task.ts"]);
    expect(ids(alpha.check())).toEqual({ ships: ["1", "2"], leftOut: ["3", "4", "5"] });
    expect(alpha.check()).toMatchObject({ phases: [{ id: "1", tasks: ["1.1"], commits: [first] }, { id: "2" }] });

    await alpha.build("B", "3.1");
    alpha.lane("B").git("push", "-q", "origin", "HEAD");
    expect(ids(alpha.check())).toEqual({ ships: ["1", "2"], leftOut: ["3", "4", "5"] });

    await alpha.mergeBack("B", "3");
    expect(alpha.check()).toMatchObject({ kind: "blocked", by: [{ phase: "3" }] });
  }, 60_000);

  test("code merged back before any task was closed blocks, and the opener and the launch change nothing", async () => {
    const beta = await start("no-ticks", { A: { 1: 1 }, B: { 2: 1 } });
    await beta.build("A", "1.1");
    await beta.mergeBack("A", "1");
    beta.commit(beta.lane("B"), "src/no-ticks/half.ts");
    await beta.mergeBack("B", "2");
    expect(beta.pushes()?.at(-1)?.by).toEqual({ lane: "B", phase: "2", unfinished: true });

    const tree = beta.shared();
    repo.write(".git/spec-board/crew/run-no-ticks.md", newRunFile({ spec: "no-ticks", overseer: SESSION, runner: "spec-tests", started: "then", caps: { workers: 1, babysitters: 1 } }));
    const everything = () => [repo.git("ls-remote", "origin"), readFileSync(join(repo.dir, ".git/spec-board/crew/run-no-ticks.md"), "utf8"), existsSync(join(repo.dir, ".git/spec-board/crew/reservations.json"))];
    const before = everything();
    // `gh pr create` has no answer here: calling it fails the test.
    const gh = routeGh(sequencedRunner([[["gh", "repo", "view"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [{ code: 1, stderr: "no pull requests found for branch" }]]]), isolatedRunner);
    const opened = await prOpen(tree.dir, ["no-ticks"], { ...beta.deps, runner: gh, clock: fakeClock() });
    expect(opened).toContain("nothing pushed or opened");
    expect(opened).toContain("phase 2: it is unfinished");
    const launched = await crewLaunch(repo.dir, ["babysit", "no-ticks", "default", "hold"], crewDepsOn(isolatedRunner, { env: { CLAUDE_CODE_SESSION_ID: SESSION } }), async () => { throw new Error("placed a folder"); });
    expect(launched).toContain("phase 2: it is unfinished");
    expect(everything()).toEqual(before);
  }, 60_000);

  test("finished work with open phases left is described, and the PR still isn't opened; local commits are named", async () => {
    const gamma = await start("early", { A: { 1: 1 }, B: { 2: 1 } });
    await gamma.build("A", "1.1");
    await gamma.mergeBack("A", "1");
    const tree = gamma.shared();
    const none = { code: 1, stderr: "no pull requests found for branch" };
    const closed = { stdout: ghPrViewJson({ number: 7, state: "CLOSED", headRefName: gamma.branch }) };
    const open = (seen: typeof none | typeof closed = none) => prOpen(tree.dir, ["early"], { ...gamma.deps, clock: fakeClock(), runner: routeGh(sequencedRunner([[["gh", "repo", "view"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [seen]]]), isolatedRunner) });
    expect(await open(closed)).toContain("reconcile CLOSED PR #7");
    await gamma.write([{ op: "create", path: prDocPath("early", "pr7"), doc: { group: "pr7", branch: "feat/early-pr-pr7", number: 7, state: "closed" } }]);
    expect(await open(closed)).toContain("Finished and ready to ship: 1 (");
    const refs = repo.git("ls-remote", "origin");
    const ready = await open();
    expect(ready).toContain("Finished and ready to ship: 1 (");
    expect(ready).toContain("Left out, work kept: 2");
    expect(ready).toContain("crew release --spec early");
    gamma.commit(tree, "src/early/local.ts");
    expect(await open()).toContain("push or update it first");
    expect(repo.git("ls-remote", "origin")).toBe(refs);
  }, 60_000);

  test("the PR worker's fix and its merge of main are part of the release; a raw push is not", async () => {
    const delta = await start("sitter", { A: { 1: 1 }, B: { 2: 1 } });
    await delta.build("A", "1.1");
    await delta.mergeBack("A", "1");
    const tree = delta.shared();
    delta.commit(repo, "src/sitter/on-main.ts");
    repo.git("push", "-q", "origin", "main");
    delta.commit(tree, "src/sitter/ci-fix.ts");
    tree.git("fetch", "-q", "origin");
    tree.git("merge", "-q", "--no-edit", "origin/main");
    await delta.holding(tree, prClaimId("default"), () => pushCommand(tree.dir, [], delta.deps));
    expect(delta.pushes()?.at(-1)).toMatchObject({ to: tree.git("rev-parse", "HEAD"), by: "sitter" });
    expect(ids(delta.check())).toEqual({ ships: ["1"], leftOut: ["2"] });

    delta.commit(tree, "src/sitter/by-hand.ts");
    tree.git("push", "-q", "origin", "HEAD");
    expect(delta.check()).toMatchObject({ kind: "reconcile", reason: expect.stringContaining("src/sitter/by-hand.ts") });
  }, 60_000);

  test("a conflict resolved with another edit in the same file belongs to whoever merged; one that throws work away is noticed", async () => {
    const eps = await start("resolve", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 1 } });
    const shared = "src/resolve/shared.ts";
    await eps.close("1.1", eps.commit(eps.lane("A"), shared, "from 1\n"));
    const [a, b] = [eps.lane("A"), eps.lane("B")];
    await eps.close("2.1", eps.commit(b, shared, "from 2\n"));
    await eps.mergeBack("A", "1");
    await expect(eps.mergeBack("B", "2")).rejects.toThrow("conflicts");
    b.write(shared, "from 1\nfrom 2\nand something else\n");
    b.commitAll("resolve");
    await eps.mergeBack("B", "2");
    expect(ids(eps.check())).toEqual({ ships: ["1", "2"], leftOut: ["3"] });

    // Main gets a version of its own, and the lane's merge keeps only that one.
    eps.commit(repo, shared, "from main\n");
    repo.git("push", "-q", "origin", "main");
    await expect(eps.mergeBack("A", "1")).rejects.toThrow("conflicts");
    a.git("checkout", "--theirs", shared);
    a.commitAll("take main's");
    eps.commit(a, "src/resolve/more.ts");
    await eps.mergeBack("A", "1");
    expect(eps.check()).toMatchObject({ kind: "reconcile", reason: expect.stringContaining(shared) });
  }, 60_000);

  test("an open question on finished work blocks, one on untouched work doesn't, and shipped work is nothing new", async () => {
    const zeta = await start("asked", { A: { 1: 1 }, B: { 2: 1 } });
    await zeta.build("A", "1.1");
    await zeta.mergeBack("A", "1");
    const ask = (id: string, phase: string) => zeta.write([{ op: "create", path: questionDocPath("asked", id), doc: { ...questionDoc({ id, about: `asked#${phase}`, question: `About ${phase}?` }) } }]);
    await ask("q1", "2");
    expect(ids(zeta.check())).toEqual({ ships: ["1"], leftOut: ["2"] });
    await ask("q2", "1");
    expect(zeta.check()).toMatchObject({ kind: "blocked", by: [{ phase: "1", reason: expect.stringContaining("About 1?") }] });
    await zeta.write([{ op: "update", path: questionDocPath("asked", "q2"), patch: { answer: { text: "Yes", by: "Anton", at: "2026-12-22T10:00:00Z" } } }]);
    repo.git("fetch", "-q", "origin");
    repo.git("merge", "-q", "--no-ff", "--no-edit", `origin/${zeta.branch}`);
    repo.git("push", "-q", "origin", "main");
    expect(zeta.check()).toEqual({ kind: "nothing-new" });
  }, 60_000);

  test("a phase held by a worker waits for its handoff, and an unreadable plan is never a smaller release", async () => {
    const eta = await start("held", { A: { 1: 1 }, B: { 2: 1 } });
    await eta.build("A", "1.1");
    await eta.mergeBack("A", "1");
    expect(await eta.holding(eta.lane("B"), "2", async () => eta.check())).toMatchObject({ kind: "blocked", by: [{ phase: "2", reason: expect.stringContaining(SESSION) }] });
    await eta.write([{ op: "delete", path: phaseDocPath("held", "2") }]);
    expect(eta.check()?.kind).toBe("reconcile");
  }, 60_000);

  test("after a squash the same lane carries only its new phase, without crediting the old one again", async () => {
    const old = await start("squash-old", { A: { 1: 1 } });
    await old.build("A", "1.1");
    await old.mergeBack("A", "1");
    const head = old.lane("A").git("rev-parse", "HEAD");
    repo.git("fetch", "-q", "origin");
    repo.git("merge", "-q", "--squash", `origin/${old.branch}`);
    repo.commitAll("squash");
    repo.git("push", "-q", "origin", "main");
    const mergedSha = repo.git("rev-parse", "HEAD");

    const next = await start("squash", { A: { 1: 1, 3: 1 }, B: { 4: 1 } }, { isolated: true });
    const lane = next.lane("A");
    lane.git("reset", "-q", "--hard", head);
    await next.close("1.1", head);
    await next.write([{ op: "update", path: phaseDocPath("squash", "1"), patch: { merges: [{ number: 7, head, mergedSha, tasks: ["1.1"] }] } }]);
    await next.mergeBack("A", "3");
    await next.build("A", "3.1");
    await next.mergeBack("A", "3");
    expect(next.delivers()).toEqual(["src/squash/3.1.ts"]);
    expect(ids(next.check())).toEqual({ ships: ["3"], leftOut: ["4"] });
  }, 60_000);

  test("a run from before pushes were saved is read from closed tasks and lanes, and asks about the rest", async () => {
    const theta = await start("older", { A: { 1: 1 }, B: { 2: 1, 3: 1 } });
    // Both lanes start from the cut. A lane cut after the other landed shares its history, and then nobody can tell.
    theta.lane("B");
    await theta.build("A", "1.1");
    theta.commit(theta.lane("A"), "src/older/tail.ts");
    await theta.mergeBack("A", "1");
    await theta.build("B", "2.1");
    await theta.mergeBack("B", "2");
    const forget = () => theta.write([{ op: "update", path: "specs/older/spec.json", patch: { specBranch: { pushes: null } } }]);
    await forget();
    expect(ids(theta.check())).toEqual({ ships: ["1", "2"], leftOut: ["3"] });
    theta.commit(theta.lane("B"), "src/older/whose.ts");
    await theta.mergeBack("B", "2");
    await forget();
    expect(theta.check()).toMatchObject({ kind: "reconcile", lane: "B", reason: expect.stringContaining("src/older/whose.ts") });
  }, 60_000);

  // The real plan from wave 4, without names: phases with only published docs beside one with working code and an open check.
  test("docs already on main don't hold a release; working code with one open task does, until that check has its own phase", async () => {
    const iota = await start("mixed", { A: { 1: 1 }, B: { 2: 2 }, C: { 3: 2 }, D: { 4: 3, 5: 2 } });
    await iota.build("A", "1.1");
    await iota.mergeBack("A", "1");
    await iota.close("2.1", iota.commit(iota.lane("B"), "docs/specs/mixed/runbook.md"));
    await iota.mergeBack("B", "2");
    expect(ids(iota.check())).toEqual({ ships: ["1"], leftOut: ["2", "3", "4", "5"] });
    await iota.build("C", "3.1");
    await iota.mergeBack("C", "3");
    expect(iota.check()).toMatchObject({ kind: "blocked", by: [{ phase: "3" }] });
    const [built, owed] = iota.phase("3").tasks;
    await iota.write([
      { op: "update", path: phaseDocPath("mixed", "3"), patch: { tasks: [built] } },
      { op: "update", path: phaseDocPath("mixed", "4"), patch: { tasks: [...iota.phase("4").tasks, owed] } },
    ]);
    expect(ids(iota.check())).toEqual({ ships: ["1", "3"], leftOut: ["2", "4", "5"] });
  }, 60_000);

  // The PRs of a spec with a crew on it: merged the way somebody merges them on github.com, then continued.
  async function releasesOf(work: Awaited<ReturnType<typeof start>>, groups: string[]) {
    const { spec } = work;
    const file = join(repo.dir, `.git/spec-board/crew/run-${spec}.md`);
    await work.write([["default", work.branch], ...groups.map((group) => [group, `feat/${spec}-pr-${group.toLowerCase()}`])].map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath(spec, group), doc: { group, branch, state: "not-opened" } })));
    repo.write(`.git/spec-board/crew/run-${spec}.md`, newRunFile({ spec, overseer: SESSION, runner: "spec-tests", started: "then", caps: { workers: 1, babysitters: 1 } }));
    return {
      merge(number: number, branch: string, how: string[]): Runner {
        repo.git("fetch", "-q", "origin");
        const headRefOid = repo.git("rev-parse", `origin/${branch}`);
        if (how.includes("--rebase")) repo.git("cherry-pick", ...repo.git("rev-list", "--reverse", "--no-merges", `main..origin/${branch}`).split("\n"));
        else repo.git("merge", "-q", ...how, `origin/${branch}`);
        if (how.includes("--squash")) repo.commitAll(`release ${number}`);
        repo.git("push", "-q", "origin", "main");
        return routeGh(sequencedRunner([
          [["gh", "repo", "view"], [{ stdout: "main\n" }]],
          [["gh", "pr", "view"], [{ stdout: ghPrViewJson({ number, state: "MERGED", headRefName: branch, headRefOid, mergeCommit: repo.git("rev-parse", "HEAD"), closedAt: "2026-12-30T10:00:00Z" }) }]],
        ]), isolatedRunner);
      },
      proceed(runner: Runner): Promise<string> {
        const deps = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: SESSION }, now: work.deps.now, asyncRunner: asyncStubRunner([[["gh", "pr", "list"], { stdout: "[]" }]]) });
        return continueCrew(repo.dir, ["--spec", spec, "--controller", controllerToken(readFileSync(file, "utf8"))], deps);
      },
      async finish(group: string, id: string) {
        const tasks = work.phase(id).tasks.map((each) => ({ ...each, doneAt: "2026-12-30T09:00:00Z" }));
        await work.write([{ op: "update", path: phaseDocPath(spec, id), patch: { tasks } }]);
        await work.mergeBack(group, id);
      },
      carried: (ids: string[]) => ids.map((id) => work.phase(id).merges?.map(({ number }) => number)),
    };
  }
  async function place(spec: string, phase: string) {
    const runner: Runner = { run: (argv, options) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
    const home = realpathSync(repo.root);
    const placed = await placeTree({ spec, phase }, placeDepsFor(repo.dir, { runner, asyncRunner: isolatedAsyncRunner, claudeHome: join(home, "claude"), env: {}, home }));
    if (!placed.ok || placed.value.kind !== "added") throw new Error(JSON.stringify(placed));
    return { how: placed.value.how, tree: workingCopy(placed.value.path) };
  }
  const nextBranch = (reply: string) => /Spec branch: (\S+)/.exec(reply)?.[1] ?? reply;

  test("two releases merged on github.com and read by number are each on their own phase, across a continued branch", async () => {
    const eta = await start("repeat", { A: { 1: 1, 2: 1 }, B: { 3: 1 } });
    const prs = await releasesOf(eta, ["A", "B"]);
    const record = (number: number, runner: Runner) => prMerge(repo.dir, [String(number)], { runner, now: eta.deps.now, env: {} });
    await eta.build("A", "1.1");
    await prs.finish("A", "1");
    // Rebased on github.com although this project squashes. The lane has one more commit nobody reviewed.
    const first = prs.merge(20, eta.branch, ["--rebase"]);
    eta.commit(eta.lane("A"), "src/repeat/unreviewed.ts");
    await record(20, first);
    expect(eta.phase("1").merges).toMatchObject([{ number: 20, tasks: ["1.1"] }]);
    expect(await eta.takeIn("A")).toContain("after the overseer's crew continue");
    const reply = await prs.proceed(first);
    const next = nextBranch(reply);
    expect(next).toStartWith("crew/repeat-");
    expect(reply).toContain("feat/repeat-pr-a (1 commit)");

    eta.lane("A").git("fetch", "-q", "origin");
    await eta.build("A", "2.1");
    await prs.finish("A", "2");
    expect(eta.delivers(next)).toEqual(["src/repeat/2.1.ts", "src/repeat/unreviewed.ts"]);
    expect(await record(21, prs.merge(21, next, ["--squash"]))).toBe(`Merged: #21 · ${repo.git("rev-parse", "--short=7", "HEAD")}`);
    expect(prs.carried(["1", "2", "3"])).toEqual([[20], [21], undefined]);
  }, 90_000);

  // Lane C is half built and holds phase 1 as it was before phase 2 rewrote it. Nobody has claimed it.
  test.each([["squash", ["--squash"]], ["merge-commit", ["--no-ff", "--no-edit"]]])("after a %s the crew goes on with a lane left out, and nothing the release removed comes back", async (how, method) => {
    const spec = `goes-on-${how}`;
    const work = await start(spec, { A: { 1: 1, 4: 1 }, B: { 2: 1 }, C: { 3: 2 }, D: { 5: 1 } }, { shipAlone: ["D"] });
    const prs = await releasesOf(work, ["A", "B", "C", "D"]);
    const squash = how === "squash";
    const alone = work.lane("D");
    const [shared, gone] = [`src/${spec}/shared.ts`, `src/${spec}/gone.ts`];
    work.commit(work.lane("A"), gone);
    await work.close("1.1", work.commit(work.lane("A"), shared, "from 1\n"));
    await prs.finish("A", "1");
    await work.takeIn("C");
    await work.build("C", "3.1");
    let lane = work.lane("C");
    lane.git("push", "-q", "origin", "HEAD");
    lane.write("notes.txt", "not saved yet\n");
    const b = work.lane("B");
    await work.takeIn("B");
    b.git("rm", "-q", gone);
    await work.close("2.1", work.commit(b, shared, "from 2\n"));
    await prs.finish("B", "2");

    const github = prs.merge(30, work.branch, method);
    work.commit(repo, shared, "from main\n");
    repo.git("push", "-q", "origin", "main");
    // The old branch gets one more push, or is deleted with the merge.
    if (squash) {
      const late = work.shared();
      late.git("reset", "-q", "--hard", `origin/${work.branch}`);
      work.commit(late, `src/${spec}/late.ts`);
      late.git("push", "-q", "origin", "HEAD");
    } else repo.git("push", "-q", "origin", `:refs/heads/${work.branch}`);

    // The push lands and its answer is lost. The next try finds the same branch.
    let lost = 0;
    const flaky: Runner = { run(argv, options) {
      const result = github.run(argv, options);
      if (!argv.includes("--atomic") || lost++) return result;
      return { code: 1, stdout: "", stderr: "the connection was reset" };
    } };
    const before = [lane.git("rev-parse", "HEAD"), lane.git("status", "--porcelain")];
    // The babysitter of a group that ships alone is at work.
    const reply = await work.holding(alone, prClaimId("D"), () => prs.proceed(flaky));
    const next = nextBranch(reply);
    expect(next).toStartWith(`crew/${spec}-`);
    expect(reply).toContain(`feat/${spec}-pr-c`);
    expect(reply.includes(`${work.branch} (1 commit)`)).toBe(squash);
    expect(reply).not.toContain(`feat/${spec}-pr-a`);
    expect(await prs.proceed(github)).toBe(reply);
    expect(lost).toBe(1);
    expect([lane.git("rev-parse", "HEAD"), lane.git("status", "--porcelain")]).toEqual(before);
    expect(work.delivers(next)).toEqual([]);
    // Lane B shipped whole and nobody touches it again.
    expect(closeCheckReport(b.dir, [spec], github)).not.toContain("merged back");

    // The folder is gone, its branch isn't. After the merge commit lane A has nothing left anywhere.
    rmSync(lane.dir, { recursive: true });
    const again = await place(spec, "3");
    expect(again.how).toBe("reused-branch");
    lane = again.tree;
    work.moveLane("C", lane);
    if (!squash) {
      const a = `feat/${spec}-pr-a`;
      repo.git("worktree", "remove", "--force", work.lane("A").dir);
      repo.git("branch", "-q", "-D", a);
      repo.git("push", "-q", "origin", `:refs/heads/${a}`);
      const fresh = await place(spec, "4");
      expect([fresh.how, fresh.tree.git("rev-parse", "HEAD")]).toEqual(["created", repo.git("rev-parse", `origin/${next}`)]);
      work.moveLane("A", fresh.tree);
    }
    await work.takeIn("C");
    expect([lane.git("show", `HEAD:${shared}`), existsSync(join(lane.dir, gone))]).toEqual(["from main", false]);
    await work.close("3.2", work.commit(lane, shared, "from main\nfrom 3\n"));
    await prs.finish("C", "3");
    expect(work.delivers(next)).toEqual([`src/${spec}/3.1.ts`, shared]);
    expect(ids(work.check())).toEqual({ ships: ["3"], leftOut: ["4"] });
    // A lane the release carried whole goes on as well.
    await work.build("A", "4.1");
    await prs.finish("A", "4");
    expect(work.delivers(next)).toEqual([`src/${spec}/3.1.ts`, `src/${spec}/4.1.ts`, shared]);
    expect(work.lane("A").git("show", `HEAD:${shared}`)).toBe("from main\nfrom 3");
    await prMerge(repo.dir, ["31"], { runner: prs.merge(31, next, method), now: work.deps.now, env: {} });
    expect(prs.carried(["1", "2", "3", "4"])).toEqual([[30], [30], [31], [31]]);
  }, 120_000);
});
