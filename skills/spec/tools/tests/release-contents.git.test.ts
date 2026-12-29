import { gitAt } from "../core/git";
import { systemGitSeams, type GitSeams } from "../core/git-seams";
import { changesHere } from "../record/changes-here";
import { planning } from "../plan/intents";
import { tickPlan } from "../plan/ops/tick";
import { noteWaiting } from "../record/unsent";
import { lookHere, sendHere } from "./send-here";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { closeCheckReport } from "../commands/close-check";
import { continueShipping } from "../commands/crew/ship-crew";
import { prMerge } from "../commands/pr/merge";
import type { Runner } from "../core/run";
import { projectCrews } from "../crew/project-crews";
import { openHub } from "../hub/open";
import { valueOf } from "./hub-fixture";
import { crewAtWork } from "./release-crew";
import { phaseDocPath, prDocPath } from "../plan/kinds";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { crewDepsOn } from "./crew-fake-deps";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, workingCopy, type TestRepo } from "./git-repo";
import { ghPrViewJson } from "./pr-factories";
import { releaseSpec, SESSION, type Lanes } from "./release-repo";
import { asyncStubRunner, routeGh, sequencedRunner } from "./stub-runner";
import { withSettings } from "./tree";
import { contentsBeforeMerge } from "./release-contents";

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
  contentsBeforeMerge(() => repo, start, ids, crewFor);

  function crewFor(spec: string) {
    const crews = valueOf(projectCrews(valueOf(openHub()), repo.dir, isolatedRunner, () => Date.now()));
    crewAtWork(crews, spec, SESSION);
    return crews;
  }

  // The PRs of a spec with a crew on it: merged the way somebody merges them on github.com, then continued.
  async function releasesOf(work: Awaited<ReturnType<typeof start>>, groups: string[]) {
    const { spec } = work;
    await work.write([["default", work.branch], ...groups.map((group) => [group, `feat/${spec}-pr-${group.toLowerCase()}`])].map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath(spec, group), doc: { group, branch, state: "not-opened" } })));
    const crews = crewFor(spec);
    return {
      merge(number: number, branch: string, how: string[]): Runner {
        repo.git("fetch", "-q", "origin");
        const headRefOid = repo.git("rev-parse", `origin/${branch}`);
        if (how.includes("--rebase")) repo.git("cherry-pick", ...repo.git("rev-list", "--reverse", "--no-merges", `main..origin/${branch}`).split("\n"));
        else repo.git("merge", "-q", ...how, `origin/${branch}`);
        if (how.includes("--squash")) repo.commitAll(`release ${number}`);
        repo.git("push", "-q", "origin", "main");
        return routeGh(sequencedRunner([
          [["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]],
          [["gh", "pr", "view"], [{ stdout: ghPrViewJson({ number, state: "MERGED", headRefName: branch, headRefOid, mergeCommit: repo.git("rev-parse", "HEAD"), closedAt: "2026-12-30T10:00:00Z" }) }]],
        ]), isolatedRunner);
      },
      crews,
      proceed(runner: Runner, seams?: Partial<GitSeams>): Promise<string> {
        const deps = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: SESSION }, now: work.deps.now, asyncRunner: asyncStubRunner([[["gh", "pr", "list"], { stdout: "[]" }]]) });
        return continueShipping(repo.dir, ["--spec", spec], crews, { ...deps, seams });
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

  test("a delayed handoff keeps the original lane through pause, takeover and publication", async () => {
    const work = await start("delayed", { A: { 1: 1 }, B: { 2: 1 } });
    const prs = await releasesOf(work, ["A", "B"]);
    const lane = work.lane("B");
    const shipped = await work.build("A", "1.1");
    await prs.finish("A", "1");
    const gh = prs.merge(19, work.branch, ["--squash"]);
    const delivery = { number: 19, head: repo.git("rev-parse", "origin/" + work.branch), phases: [{ id: "1", tasks: ["1.1"], commits: [shipped] }] };
    await work.write([{ op: "update", path: prDocPath(work.spec, "default"), patch: { number: 19, state: "open", delivery } }]);
    await prMerge(repo.dir, ["19"], { runner: gh, now: work.deps.now, env: {} });
    await lookHere(repo.dir, isolatedRunner);
    const sha = work.commit(lane, "src/delayed/2.1.ts");
    lane.git("push", "-q", "origin", "HEAD");
    const evidence = sha + " on origin/feat/delayed-pr-b";
    const args = { spec: work.spec, phase: "2", task: "2.1", evidence, at: new Date().toISOString(), tree: "B" };
    const changes = changesHere(gitAt(repo.dir, isolatedRunner), () => {})!;
    const saved = changes.save({ command: "tick", args }, tickPlan(args), planning);
    if (saved.kind !== "saved") throw Error(JSON.stringify(saved));
    const attempt = (during: () => Promise<void>) => prs.proceed(gh, { recordPorts(git, startSender) {
      const ports = systemGitSeams.recordPorts(git, startSender)!;
      return { ...ports, changes: { ...changes, async letLeave(these) {
        expect(valueOf(changes.waiting()).filter(these).map(row => row.id)).toEqual([saved.id]);
        await during();
        return valueOf(changes.waiting()).filter(these);
      } } };
    } });
    valueOf(noteWaiting(prs.crews.hub, [{ id: saved.id, reason: "remote offline" }]));
    const pending = await attempt(async () => {});
    expect(pending).toContain("board change #" + saved.id);
    expect(pending).toContain("remote offline");
    expect(pending).toContain("2.1");
    expect(work.phase("2").tasks[0]?.done).toBe(false);
    const stale = (reason: string | null) => work.write([{ op: "update", path: "specs/delayed/spec.json", patch: { stale: reason } }]);
    expect(await attempt(() => stale("new decision"))).toContain("new decision");
    await stale(null);
    const state = (paused: boolean) => valueOf(prs.crews.store.change(rows => ({ ok: true, value: { ...rows,
      runs: rows.runs.map(run => run.spec === work.spec ? { ...run, state: paused ? "paused" as const : "running" as const } : run) } })));
    expect(await attempt(async () => { state(true); })).toContain("paused");
    state(false);
    expect(await attempt(async () => { crewAtWork(prs.crews, work.spec, SESSION); })).toMatch(/finished|took this crew over/);
    expect(repo.git("ls-remote", "origin", "refs/heads/crew/delayed-*")).toBe("");
    const reply = await attempt(() => sendHere({ commonDir: prs.crews.commonDir }, isolatedRunner));
    expect(nextBranch(reply)).toStartWith("crew/delayed-");
    expect(work.phase("2")).toMatchObject({ pr: "B", tasks: [{ done: true, evidence }] });
    await work.mergeBack("B", "2");
    expect(work.delivers(nextBranch(reply))).toEqual(["src/delayed/2.1.ts"]);
  }, 90_000);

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
