import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { roundFor } from "./after-round";
import { heldInHub, pushClaim } from "./claims-in-hub";
import { phaseDeps } from "./command-deps";
import { sendHere } from "./send-here";
import { claimCommand, type ClaimDeps } from "../commands/claim";
import { placesInHub } from "../commands/crew/phase-places";
import { continueShipping } from "../commands/crew/ship-crew";
import { launchCommand } from "../commands/launch";
import { mergeBackReport } from "../commands/merge-back";
import { phaseCommand } from "../commands/phase";
import { prMerge } from "../commands/pr/merge";
import { publishDocsReport } from "../commands/publish-docs";
import { pushReport } from "../commands/push";
import { recordCommand, systemRecordDeps } from "../commands/record";
import { gitAt } from "../core/git";
import type { RunOptions, Runner } from "../core/run";
import { projectCrews, type ProjectCrews } from "../crew/project-crews";
import { occupies } from "../crew/rules/crews";
import { hubFolder, valueOf } from "./hub-fixture";
import { prDocPath, specDocPath } from "../plan/kinds";
import { readPlansNow } from "../plan/read-plans";
import { pushGate } from "../plan/push-gate";
import { openPr } from "../pr/actions/open";
import { NOW } from "./board-factories";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { ghPrViewJson } from "./pr-factories";
import { releaseRequest, sealedRelease } from "./record-factories";
import { releaseSpec, SESSION, type ReleaseSpec } from "./release-repo";
import { asyncStubRunner, routeGh, sequencedRunner } from "./stub-runner";
import { createTree, withSettings, type Tree } from "./tree";

const LONG = 90_000;
const asked = releaseRequest();
const sealedFor = ({ branch, cutFrom }: ReleaseSpec) => releaseRequest({ pr: 42, sealed: sealedRelease({ branch, base: cutFrom, head: cutFrom, shipAlone: ["F"] }) });

describe("a release holds its spec (real git)", () => {
  let repo: TestRepo;
  let second: WorkingCopy;
  let claude: Tree;
  const hub = hubFolder();
  let crews: ProjectCrews;
  beforeAll(() => {
    repo = repoWithOrigin("release-hold-");
    withSettings(repo);
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
    second = repo.clone("second");
    claude = createTree("release-hold-claude-");
    crews = valueOf(projectCrews(hub.open(), repo.dir, isolatedRunner, () => NOW.getTime()));
  });
  afterAll(() => {
    hub[Symbol.dispose]();
    repo.cleanup();
    claude.cleanup();
  });

  const placed = () => crews.store.read().workers.filter(occupies);
  const runner: Runner = { run: (argv, options) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  // Acts right before, or loses the answer right after, the first push of the claim.
  const aroundClaim = (spec: string, { before, lost }: { before?: () => void; lost?: true }): Runner => {
    let first = true;
    return { run(argv: readonly string[], options?: RunOptions) {
      const claims = first && argv.includes("push") && argv.some((arg) => arg.includes(`:refs/spec-claims/${spec}/`));
      if (claims) {
        first = false;
        before?.();
      }
      const result = runner.run(argv, options);
      return claims && lost ? { code: 128, stdout: "", stderr: "fatal: the remote end hung up" } : result;
    } };
  };
  const deps = (cwd: string, id: string, on: Runner = runner, codex = false): ClaimDeps => {
    const env = codex ? { CODEX_THREAD_ID: id } : { CLAUDE_CODE_SESSION_ID: id };
    return { runner: on, asyncRunner: isolatedAsyncRunner, claudeHome: claude.root, now: NOW, host: "laptop", env,
      ...(cwd === second.dir ? {} : { places: placesInHub(crews, realpathSync(cwd), crewDepsOn(on, { env })) }) };
  };
  const take = (tree: WorkingCopy, spec: string, phase: string, id: string, on?: Runner) => claimCommand(realpathSync(tree.dir), ["take", spec, phase], deps(tree.dir, id, on));
  const originClaim = (spec: string, phase: string) => repo.git("ls-remote", "origin", `refs/spec-claims/${spec}/${phase}`);
  const originTip = (branch: string) => repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0];
  const localClaim = (_: WorkingCopy, spec: string, phase: string) => heldInHub(gitAt(repo.dir, isolatedRunner)).some((claim) => claim.spec === spec && claim.phase === phase);
  // A document written synchronously, from the other clone, as the overseer's machine does it.
  const request = (work: ReleaseSpec, release: unknown) => {
    second.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/other-machine");
    const doc = { ...JSON.parse(second.git("show", `refs/other-machine:${specDocPath(work.spec)}`)), release };
    second.write("request.json", JSON.stringify(doc));
    const blob = second.git("hash-object", "-w", "request.json");
    rmSync(join(second.dir, "request.json"));
    const index = { env: { GIT_INDEX_FILE: join(second.dir, ".git/request-index") }, cwd: second.dir };
    const git = (...args: string[]) => isolatedRunner.run(["git", ...args], index).stdout.trim();
    git("read-tree", "refs/other-machine");
    git("update-index", "--add", "--cacheinfo", `100644,${blob},${specDocPath(work.spec)}`);
    const commit = git("commit-tree", git("write-tree"), "-p", "refs/other-machine", "-m", "release");
    second.git("push", "-q", "origin", `${commit}:refs/spec-board/record`);
  };

  test.each([["claude", false], ["codex", true]])("%s: a request written before the claim lands leaves nothing of the claim behind", async (host, codex) => {
    const work = await releaseSpec(repo, isolatedRunner, `late-${host}`, { A: { 1: 1 }, B: { 2: 1 } });
    const lane = work.lane("A");
    const tip = originTip(`feat/late-${host}-pr-a`);
    const racing = aroundClaim(work.spec, { before: () => request(work, asked) });
    const cwd = realpathSync(lane.dir);
    const reply = await claimCommand(cwd, ["take", work.spec, "1"], deps(lane.dir, codex ? crypto.randomUUID() : SESSION, racing, codex));
    expect(reply).toStartWith(`claim refused: ${work.spec} phase 1`);
    expect(originClaim(work.spec, "1")).toBe("");
    expect(localClaim(lane, work.spec, "1")).toBeFalse();
    expect(placed()).toEqual([]);
    expect(originTip(`feat/late-${host}-pr-a`)).toBe(tip);
  }, LONG);

  test("two clones, the claim first: it goes on until the seal, and one that comes later doesn't", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "first", { A: { 1: 1 }, B: { 2: 1 }, F: { 3: 1 } }, { shipAlone: ["F"] });
    const lane = work.lane("A");
    expect(await take(lane, "first", "1", SESSION)).toContain("claim: took");
    request(work, asked);
    expect(originClaim("first", "1")).not.toBe("");
    expect(await take(lane, "first", "1", SESSION)).toContain("already yours");

    second.git("pull", "-q", "origin", "main");
    second.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/spec-board-remote/record");
    expect(await take(second, "first", "2", "s2")).toStartWith("claim refused:");
    expect(originClaim("first", "2")).toBe("");
    expect(await take(second, "first", "3", "s2")).toContain("claim: took");

    request(work, sealedFor(work));
    expect(await take(lane, "first", "1", SESSION)).toStartWith("claim refused:");
    expect(originClaim("first", "1")).toBe("");
    expect(placed()).toEqual([]);

    // An older version with a stale board copy claims without asking. Whoever reads the claims sees it.
    const older = { spec: "first", phase: "2", sessionId: "older", workspace: second.dir, claimedAt: NOW.toISOString() };
    pushClaim(gitAt(second.dir, isolatedRunner), { claim: older, holder: { user: "spec-tests", host: "desktop" } }, { kind: "absent" });
    expect(work.check()).toMatchObject({ kind: "blocked", by: [{ phase: "2", reason: expect.stringContaining("older") }] });
  }, LONG);

  test("a lost answer keeps the claim where the other side can find it, and the next try settles it", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "lost", { A: { 1: 1 } });
    const lane = work.lane("A");
    // The claim landed, nobody confirmed it, and the claims can't be read either.
    const gone = aroundClaim("lost", { lost: true });
    const silent: Runner = { run: (argv, options) => (argv.includes("ls-remote") && argv.some((arg) => arg.includes("spec-claims")) ? { code: 128, stdout: "", stderr: "fatal: no answer" } : gone.run(argv, options)) };
    const reply = await take(lane, "lost", "1", SESSION, silent);
    expect(reply).toStartWith("claim refused:");
    expect(reply).toContain("Don't know yet");
    expect(originClaim("lost", "1")).not.toBe("");
    expect(localClaim(lane, "lost", "1"), "not before a release was asked for").toBeFalse();
    request(work, sealedFor(work));
    expect(await take(lane, "lost", "1", SESSION)).toStartWith("claim refused:");
    expect(originClaim("lost", "1")).toBe("");
    expect(localClaim(lane, "lost", "1")).toBeFalse();
  }, LONG);

  const gh = (view: object) => routeGh(sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [view]]]), runner);
  // The opener itself: `pr open` refuses a spec with open phases before it gets here, until 4a lets a release through.
  const open = (tree: WorkingCopy, spec: string, view: object) => openPr(tree.dir, { spec, draft: false }, { runner: gh(view), now: () => new Date(), clock: fakeClock(), plans: () => readPlansNow(tree.dir, { runner }, new Date()), gate: pushGate(tree.dir, { runner }) });
  // Every command that can move the branch checked out in `tree`.
  const pushesFrom = (tree: WorkingCopy, { spec, deps: at }: ReleaseSpec): Record<string, () => string | Promise<string>> => ({
    push: () => pushReport(tree.dir, [], runner),
    "publish-docs": () => publishDocsReport(tree.dir, [spec], runner),
    tick: () => phaseCommand(tree.dir, ["tick", spec, "2", "2.1"], { ...at, runner, env: { CLAUDE_CODE_SESSION_ID: SESSION } }),
    "claim of a phase that ships alone": () => take(tree, spec, "3", "alone"),
    "pr open": () => open(tree, spec, { code: 1, stderr: "no pull requests found for branch" }),
  });

  test("a sealed branch moves for its PR's worker alone, whichever command pushes", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "closed", { A: { 1: 1 }, B: { 2: 1 }, F: { 3: 1 } }, { shipAlone: ["F"] });
    await work.build("A", "1.1");
    const shared = work.shared();
    request(work, sealedFor(work));
    work.commit(shared, "docs/specs/closed/note.md");
    const tip = originTip(work.branch);
    for (const [name, run] of Object.entries(pushesFrom(shared, work))) {
      expect(await run(), name).toBeTruthy();
      expect(originTip(work.branch), name).toBe(tip);
    }
    // Neither does the PR's own worker from a stale folder, unless it says so with a push.
    const { push: _onPurpose, ...rest } = pushesFrom(shared, work);
    const claimed = await take(shared, "closed", prClaimId("default"), SESSION);
    expect(claimed).toContain("claim: took");
    expect(claimed).toContain("lacks");
    for (const [name, run] of Object.entries(rest)) {
      await run();
      expect(originTip(work.branch), name).toBe(tip);
    }
    expect(work.phase("2").tasks[0]?.done).toBeFalse();
    // Marking the draft ready would start its checks. `gh pr ready` has no answer here.
    expect(await open(shared, "closed", { stdout: ghPrViewJson({ number: 42, state: "OPEN", isDraft: true, headRefName: work.branch }) })).toContain("closed for PR #42");
    const place = async () => { throw Error("placed"); };
    expect(await launchCommand(repo.dir, ["execute", "closed", "2"], { runner, env: {}, place })).toContain("waits for PR #42");
    expect(await work.mergeBack("A", "1")).toContain("saved on origin/feat/closed-pr-a");
    expect(originTip(work.branch)).toBe(tip);
    expect(originTip("feat/closed-pr-a")).toBe(work.lane("A").git("rev-parse", "HEAD"));

    await work.holding(shared, prClaimId("default"), async () => pushReport(shared.dir, [], runner));
    expect(originTip(work.branch)).toBe(shared.git("rev-parse", "HEAD"));
  }, LONG);

  test("a person takes a phase over from a session that runs here, not into a closed release, and the old one merges nothing back", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "taken", { A: { 1: 1 }, B: { 2: 1 } });
    const lane = work.lane("A"), elsewhere = work.lane("B");
    expect(await take(lane, "taken", "1", SESSION)).toContain("claim: took");
    const over = () => claimCommand(realpathSync(elsewhere.dir), ["take", "taken", "1", "--take-over"], deps(elsewhere.dir, "next"));
    const holder = () => [...heldInHub(gitAt(repo.dir, isolatedRunner)).filter(({ spec }) => spec === "taken").map(({ session }) => session), ...placed().filter(({ spec }) => spec === "taken").map(({ session }) => session)];
    // The old session answers for as long as this process runs.
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: SESSION, cwd: lane.dir, procStart: "start", status: "busy", name: "taken execute 1", updatedAt: NOW.getTime() }));
    request(work, sealedFor(work));
    expect(await over()).toContain("Nothing was taken");
    expect(holder()).toEqual([SESSION, SESSION]);
    request(work, undefined);
    expect(await over()).toContain("claim: took over taken phase 1 from");
    expect(holder()).toEqual(["next", "next"]);

    work.commit(lane, "src/taken/late.ts");
    const tips = () => [originTip(work.branch), originTip("feat/taken-pr-a"), originTip("main")], before = tips();
    const env = { CLAUDE_CODE_SESSION_ID: SESSION };
    expect(await mergeBackReport(lane.dir, ["taken", "--push"], { ...work.deps, runner, env })).toContain("this session no longer has phase 1 of taken");
    expect(tips()).toEqual(before);
    expect(await mergeBackReport(elsewhere.dir, ["taken", "--push"], { ...work.deps, runner, env: { CLAUDE_CODE_SESSION_ID: "next" } })).toContain("Merged back");
    await claimCommand(realpathSync(elsewhere.dir), ["release", "taken", "1"], deps(elsewhere.dir, "next"));
  }, LONG);

  test("between a merge on github.com and the next branch nothing starts, the deleted branch stays gone, and the crew goes on", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "gap", { A: { 1: 1 }, B: { 2: 2 }, F: { 3: 1 } }, { shipAlone: ["F"] });
    await work.write([["default", work.branch], ...["A", "B", "F"].map((group) => [group, `feat/gap-pr-${group.toLowerCase()}`])].map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath("gap", group), doc: { group, branch, state: "not-opened" } })));
    work.lane("B");
    await work.build("A", "1.1");
    await work.mergeBack("A", "1");
    const shared = work.shared();
    shared.git("fetch", "-q", "origin");
    shared.git("reset", "-q", "--hard", `origin/${work.branch}`);
    request(work, sealedFor(work));

    // A tick made offline on the shared branch itself.
    await roundFor(shared.dir, new Date());
    const offline: Runner = { run: (argv, options) => (["fetch", "push", "ls-remote"].some((verb) => argv.includes(verb)) ? { code: 128, stdout: "", stderr: "fatal: unable to access origin" } : runner.run(argv, options)) };
    work.commit(shared, "src/gap/2.1.ts");
    const env = { CLAUDE_CODE_SESSION_ID: SESSION };
    expect(await phaseCommand(shared.dir, ["tick", "gap", "2", "2.1"], phaseDeps({ ...work.deps, runner: offline, env }))).toContain("saved here, not sent yet");

    repo.git("fetch", "-q", "origin");
    const headRefOid = repo.git("rev-parse", `origin/${work.branch}`);
    repo.git("merge", "-q", "--squash", `origin/${work.branch}`);
    repo.commitAll("release 42");
    repo.git("push", "-q", "origin", "main", `:refs/heads/${work.branch}`);
    const github = gh({ stdout: ghPrViewJson({ number: 42, state: "MERGED", headRefName: work.branch, headRefOid, mergeCommit: repo.git("rev-parse", "HEAD"), closedAt: "2026-12-30T10:00:00Z" }) });
    await prMerge(repo.dir, ["42"], { runner: github, now: work.deps.now, env: {} });

    expect(await take(work.lane("B"), "gap", "2", SESSION)).toStartWith("claim refused:");
    expect(originClaim("gap", "2")).toBe("");
    // A remote that didn't answer is asked again after a minute.
    const send = () => sendHere({ commonDir: join(realpathSync(repo.dir), ".git") }, runner, () => Date.now() + 61_000);
    const status = () => recordCommand(shared.dir, ["status"], { ...systemRecordDeps(), runner, env, now: work.deps.now });
    await send();
    expect(await status()).toContain("is closed for PR #42");
    for (const [name, run] of Object.entries(pushesFrom(shared, work))) {
      await run();
      expect(originTip(work.branch), name).toBe("");
    }
    await claimCommand(realpathSync(shared.dir), ["release", "gap", "3"], deps(shared.dir, "alone"));

    const { project, commonDir } = crews;
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [{ id: "gap", project, commonDir, spec: "gap", overseer: SESSION, runner: "spec-tests", state: "running", workers: 1, babysitters: 1, startedAt: 1 }] } })));
    const reply = await continueShipping(repo.dir, ["--spec", "gap"], crews, crewDepsOn(github, { env, now: work.deps.now, asyncRunner: asyncStubRunner([[["gh", "pr", "list"], { stdout: "[]" }]]) }));
    const next = /Spec branch: (crew\/gap-\S+)/.exec(reply)?.[1];
    expect(next, reply).toBeString();

    await send();
    expect(await status()).toContain("was not kept");
    await pushReport(shared.dir, [], runner);
    expect(originTip(work.branch)).toBe("");
    expect(await mergeBackReport(work.lane("B").dir, ["gap"], { ...work.deps, runner })).toContain("Merged");
    // The overseer itself takes no phase.
    expect(await take(work.lane("B"), "gap", "2", "next")).toContain("claim: took");
  }, LONG);
});
