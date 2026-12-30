import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { roundFor } from "./after-round";
import { heldInHub, pushClaim } from "./claims-in-hub";
import { phaseDeps } from "./command-deps";
import { sendHere } from "./send-here";
import { claimCommand as claimHere, type ClaimDeps } from "../commands/claim";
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
import type { Runner } from "../core/run";
import { projectCrews, type ProjectCrews } from "../crew/project-crews";
import { occupies } from "../crew/rules/crews";
import { hubFolder, valueOf } from "./hub-fixture";
import { prDocPath } from "../plan/kinds";
import { readPlansNow } from "../plan/read-plans";
import { pushGate } from "../plan/push-gate";
import { openPr } from "../pr/actions/open";
import { NOW } from "./board-factories";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { ghPrViewJson } from "./pr-factories";
import { releaseRequest, sealedRelease } from "./record-factories";
import { aroundClaim, writeRequest, mergeRelease, releaseSpec, SESSION, type ReleaseSpec } from "./release-repo";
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
  const deps = (cwd: string, id: string, on: Runner = runner, codex = false): ClaimDeps => {
    const env = codex ? { CODEX_THREAD_ID: id } : { CLAUDE_CODE_SESSION_ID: id };
    return { runner: on, asyncRunner: isolatedAsyncRunner, claudeHome: claude.root, now: NOW, host: "laptop", env,
      ...(cwd === second.dir ? {} : { places: placesInHub(crews, realpathSync(cwd), crewDepsOn(on, { env })) }) };
  };
  const commonOf = (cwd: string) => join(realpathSync(cwd === second.dir || cwd === realpathSync(second.dir) ? second.dir : repo.dir), ".git");
  // With the look that begins behind every command, and with what whoever sends does after it.
  const claimCommand = async (cwd: string, args: readonly string[], given: ClaimDeps): Promise<string> => {
    await roundFor(cwd, new Date());
    const said = await claimHere(cwd, args, given);
    await sendHere({ commonDir: commonOf(cwd) }, given.runner);
    return said;
  };
  const take = (tree: WorkingCopy, spec: string, phase: string, id: string, on?: Runner) => claimCommand(realpathSync(tree.dir), ["take", spec, phase], deps(tree.dir, id, on));
  const originClaim = (spec: string, phase: string) => repo.git("ls-remote", "origin", `refs/spec-claims/${spec}/${phase}`);
  const originTip = (branch: string) => repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0];
  const localClaim = (_: WorkingCopy, spec: string, phase: string) => heldInHub(gitAt(repo.dir, isolatedRunner)).some((claim) => claim.spec === spec && claim.phase === phase);
  const request = (work: ReleaseSpec, release: unknown) => writeRequest(second, work, release);

  test.each([["claude", false], ["codex", true]])("%s: a request written before the claim lands leaves nothing of the claim behind", async (host, codex) => {
    const work = await releaseSpec(repo, isolatedRunner, `late-${host}`, { A: { 1: 1 }, B: { 2: 1 } });
    const lane = work.lane("A");
    const tip = originTip(`feat/late-${host}-pr-a`);
    const racing = aroundClaim(runner, work.spec, { before: () => request(work, asked) });
    const cwd = realpathSync(lane.dir);
    expect(await claimCommand(cwd, ["take", work.spec, "1"], deps(lane.dir, codex ? crypto.randomUUID() : SESSION, racing, codex))).toContain("claim: took");
    expect(originClaim(work.spec, "1")).toBe("");
    expect(localClaim(lane, work.spec, "1")).toBeFalse();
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
    expect(placed().filter(({ spec }) => spec === "first")).toEqual([]);

    // An older version with a stale board copy claims without asking. Whoever reads the claims sees it.
    const older = { spec: "first", phase: "2", sessionId: "older", workspace: second.dir, claimedAt: NOW.toISOString() };
    pushClaim(gitAt(second.dir, isolatedRunner), { claim: older, holder: { user: "spec-tests", host: "desktop" } }, { kind: "absent" });
    expect(work.check()).toMatchObject({ kind: "blocked", by: [{ phase: "2", reason: expect.stringContaining("older") }] });
  }, LONG);

  test("a claim whose answer got lost is found on origin, and a release that came meanwhile takes it back", async () => {
    const work = await releaseSpec(repo, isolatedRunner, "lost", { A: { 1: 1 } });
    const lane = work.lane("A");
    // The claim landed, nobody confirmed it, and the claims can't be read either.
    const gone = aroundClaim(runner, "lost", { lost: true });
    const silent: Runner = { run: (argv, options) => (argv.includes("ls-remote") && argv.some((arg) => arg.includes("spec-claims")) ? { code: 128, stdout: "", stderr: "fatal: no answer" } : gone.run(argv, options)) };
    expect(await take(lane, "lost", "1", SESSION, silent)).toContain("claim: took");
    expect(originClaim("lost", "1")).not.toBe("");
    request(work, sealedFor(work));
    expect(await take(lane, "lost", "1", SESSION)).toStartWith("claim refused:");
    expect(originClaim("lost", "1")).toBe("");
    expect(localClaim(lane, "lost", "1")).toBeFalse();
  }, LONG);

  const gh = (view: object) => routeGh(sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [view]]]), runner);
  // Exercise the push gate directly even when the command would stop on unfinished phases.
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

    const github = gh({ stdout: mergeRelease(repo, work, 42) });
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
    expect(await status()).toContain("is not on the board: ");
    await pushReport(shared.dir, [], runner);
    expect(originTip(work.branch)).toBe("");
    expect(await mergeBackReport(work.lane("B").dir, ["gap"], { ...work.deps, runner })).toContain("Merged");
    // The overseer itself takes no phase.
    expect(await take(work.lane("B"), "gap", "2", "next")).toContain("claim: took");
  }, LONG);
});
