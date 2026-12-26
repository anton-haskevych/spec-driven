import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";

import { claimsOf } from "../claims/claim-store";
import { RESTART_THEM } from "../commands/crew/cloud-steps";
import { launchWorker } from "../commands/crew/launch-worker";
import { tickCrew } from "../commands/crew/tick-crew";
import { cloudOn } from "../commands/crew/worker-hosts";
import type { AsyncRunner } from "../core/run";
import type { TerminalRunner } from "../core/run-in-terminal";
import { projectCrews, type ProjectCrews } from "../crew/project-crews";
import { MOVE_NOW } from "../crew/message-text";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { change } from "../hub/change";
import { openHub, read } from "../hub/open";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { crewDepsOn, type FakeCrewDeps } from "./crew-fake-deps";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";
import { ALPHA_PHASES, joinedRepo, recordPhase } from "./joined-repo";
import { sendsHere } from "./send-here";
import { cannedGh } from "./stub-runner";
import { arrival, changeAtCut, cloudLane, existingLane, integration, lane, phase } from "./cloud-lane";

const REAL_GIT_MS = 30_000, LANE = "feat/alpha";
const SAID = "Created cloud session: alpha\nView: https://claude.ai/code/session_01AbC?from=cli&m=0\n";
const SETTINGS = (more: string) => `---\ndocs: main\nboard:\n  record: on\n${more}---\n`;

test("a new lane from stale integration gets main's prerequisite and phase before cloud dispatch", async () => {
  using it = cloudLane();
  const shared = it.remote(integration), main = it.remote("main");
  expect(await it.launch()).toContain("In the cloud: alpha 2");
  const row = it.rows().at(-1)!, base = row.cloud!.base!;
  expect(it.sent).toEqual([{ phase: base, cloud: base, shared, owner: row.session, prompt: expect.stringContaining("build on the new prerequisite") }]);
  expect(it.sent[0]!.prompt).toContain("integration guidance");
  expect(row.launch?.head).toBe(base);
  for (const tip of [main, shared]) expect(it.repo.git("merge-base", tip, base)).toBe(tip);
  expect(it.repo.git("show", base + ":prerequisite")).toBe("ready");
}, REAL_GIT_MS);

for (const recreate of [false, true]) test(`a ${recreate ? "recreated" : "reused"} cloud lane preserves local and published work`, async () => {
  using it = cloudLane();
  const folder = existingLane(it), shared = it.remote(integration);
  const tips = [folder.git("rev-parse", "HEAD"), it.remote(lane), shared, it.remote("main")];
  if (recreate) it.repo.git("worktree", "remove", folder.dir);
  expect(await it.launch()).toContain("In the cloud: alpha 2");
  const base = it.remote(lane);
  for (const tip of tips) expect(it.repo.git("merge-base", tip, base)).toBe(tip);
  expect(it.sent).toMatchObject([{ cloud: base, phase: base, shared }]);
  expect(it.remote(integration)).toBe(shared);
}, REAL_GIT_MS);

test("a dirty or conflicting lane stays recoverable without moving either published branch", async () => {
  using it = cloudLane();
  const folder = existingLane(it), shared = it.remote(integration), published = it.remote(lane);
  folder.write("prerequisite", "local");
  expect(await it.launch()).toContain("unsaved edits");
  folder.commitAll("local prerequisite");
  const local = folder.git("rev-parse", "HEAD");
  expect(await it.launch()).toContain("Conflicts in prerequisite");
  expect([folder.git("status", "--porcelain"), folder.git("rev-parse", "HEAD"), it.remote(lane), it.remote(integration)]).toEqual(["", local, published, shared]);
  expect([it.sent, it.claims()]).toEqual([[], []]);
}, REAL_GIT_MS);

for (const change of ["owner", "integration", "unreadable"] as const) test(`cloud dispatch stops on a late change: ${change}`, async () => {
  using it = cloudLane();
  changeAtCut(it, change);
  const result = await it.launch();
  expect(it.sent, result).toHaveLength(0);
  expect(result).toContain(change === "unreadable" ? "connection lost" : change === "owner" ? "refs/spec-claims" : integration);
  expect(it.rows()).toMatchObject([{ state: "withdrawn" }]);
  expect(it.remote(integration)).toBe(it.shared.git("rev-parse", "HEAD"));
  if (change === "owner") expect(it.repo.git("--git-dir", it.repo.origin, "log", "-1", "--format=%B", "refs/spec-claims/alpha/2")).toContain("new-owner");
}, REAL_GIT_MS);

test("missing phase text in a committed lane prevents dispatch", async () => {
  using it = cloudLane();
  const folder = it.repo.addWorktree("existing", lane);
  folder.git("rm", "-q", phase);
  folder.commitAll("remove phase text");
  expect(await it.launch()).toContain("can't be read");
  expect([it.sent, it.claims()]).toEqual([[], []]);
}, REAL_GIT_MS);

test("automatic retry after withdrawal keeps one claim and reconciles a lost reply on its own branch", async () => {
  using it = cloudLane(true);
  changeAtCut(it, "integration");
  expect(await it.launch()).toContain("changed on origin");
  expect(it.claims()).toHaveLength(0);
  it.fill();
  const result = await it.tick(it.shared.dir);
  expect(it.rows().map(w => w.state), result).toEqual(["withdrawn", "uncertain"]);
  const retry = it.rows()[1]!, base = it.remote(lane);
  expect(it.sent).toMatchObject([{ phase: base, cloud: base, owner: retry.session, shared: it.remote(integration) }]);
  expect(it.claims()).toMatchObject([{ session: retry.session }]);
  expect(await it.launch()).toContain("held");
  const finish = arrival(it, retry.cloud!.branch);
  const settled = await it.tick();
  expect(it.rows().map(w => w.state), settled).toEqual(["withdrawn", "started"]);
  expect(it.rows()[1]?.cloud).toMatchObject({ base, filled: true, session: "session_Lane" });
  expect(it.remote(integration)).toBe(it.sent[0]!.shared);
  const done = await finish();
  expect(it.rows()[1]?.state, done.result).toBe("ended");
  expect([done.held, it.messages]).toEqual([it.sent[0]!.shared, [expect.stringContaining("decision-lane.md")]]);
  expect(recordPhase(it.repo, "2").tasks).toMatchObject([{ done: true, evidence: done.task + " on origin/" + lane }]);
  expect([it.repo.git("merge-base", it.remote(integration), done.tip), it.sent.length]).toEqual([done.tip, 1]);
  expect(it.sent[0]!.prompt).toContain("Run the merge checks on this prepared lane");
  expect(it.sent[0]!.prompt).toContain(base);
}, 60_000);

describe("a phase goes to Claude's cloud (real git)", () => {
  let repo: TestRepo, folder: WorkingCopy, crews: ProjectCrews, deps: FakeCrewDeps, root: string, seat: string, home: ReturnType<typeof hubFolder>;
  const saved = process.env.SPEC_HUB, started: { argv: readonly string[]; cwd?: string }[] = [];
  let terminal: TerminalRunner["run"] = async () => ({ text: SAID, end: "enough" });

  beforeAll(() => {
    home = hubFolder();
    process.env.SPEC_HUB = home.root;
    const [second] = ALPHA_PHASES as [PhaseDoc];
    repo = joinedRepo("spec-cloud-launch-", [second]);
    folder = repo.addWorktree("lane", LANE);
    root = realpathSync(repo.dir);
    seat = realpathSync(repo.addWorktree("overseer", "overseers-own").dir);
    const path = realpathSync(folder.dir), claudeHome = join(repo.root, "claude");
    mkdirSync(join(claudeHome, "sessions"), { recursive: true });
    const cloud = cloudOn({}, { run: (argv, options) => { started.push({ argv, cwd: options.cwd }); return terminal(argv, options); } }, { run: async () => { throw Error("nobody is written to here"); } });
    const gh = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);
    // It is asked for the weekly limit, and here it doesn't know.
    const noClaude: AsyncRunner = { run: async (argv, options) => argv[0] === "claude" ? { code: 1, stdout: "", stderr: "not logged in" } : gh.run(argv, options) };
    deps = { ...crewDepsOn(isolatedRunner, { claudeHome, now: () => new Date(), env: { CLAUDE_CODE_SESSION_ID: "s-overseer" }, asyncRunner: noClaude,
      place: async () => ({ ok: true, value: { kind: "found", path, branch: LANE } }) }), seams: sendsHere(isolatedRunner) } as FakeCrewDeps;
    deps.hosts = { ...deps.hosts, "claude-cloud": cloud };
    crews = valueOf(projectCrews(valueOf(openHub()), root, isolatedRunner, () => Date.now()));
    const run: CrewRun = { id: "crew", project: crews.project, commonDir: crews.commonDir, spec: "alpha", overseer: "s-overseer", runner: "spec-tests", state: "running", workers: 1, babysitters: 1, startedAt: 0 };
    const elsewhere = [1, 2, 3, 4, 5, 6].map((slot): Worker => ({ id: `x${slot}`, project: "elsewhere", host: "codex", kind: "execute", spec: "other", target: String(slot), title: `other ${slot}`, madeAt: 0, state: "started", slot, session: `codex-${slot}` }));
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [run], workers: elsewhere } })));
  });
  afterAll(() => {
    crews.hub.close();
    home[Symbol.dispose]();
    process.env.SPEC_HUB = saved;
    repo.cleanup();
  });

  const launch = (...words: string[]) => launchWorker(root, words, crews, deps);
  const onOrigin = (pattern: string) => repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname) %(objectname)", pattern);
  const settings = (more: string) => {
    repo.write("docs/specs/alpha/reviews/2026-12-23.md", "# Review\n");
    repo.write("docs/specs/_playbook/settings.md", SETTINGS(more));
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
  };
  const writer = () => valueOf(read(crews.hub, (db) => db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'min_writer'").get()))?.value;
  const cloudRows = () => crews.store.read().workers.filter(({ cloud }) => cloud);
  // What a refusal must not leave behind.
  const taken = () => ({ rows: cloudRows().length, claims: valueOf(claimsOf(crews.hub, crews.project)).length, onOrigin: onOrigin("refs/spec-claims") + onOrigin("refs/heads/cloud") + onOrigin(`refs/heads/${LANE}`), started: started.length, writer: writer() });
  const NOTHING = { rows: 0, claims: 0, onOrigin: "", started: 0, writer: "2" };

  test("whatever speaks against it is said before anything is taken, and stops nobody", async () => {
    const refusals: [string, string][] = [];
    const refused = async (said: string, ...words: string[]) => { refusals.push([await launch(...words), said]); };
    await refused("no cloud setup yet, so nothing was started there", "execute", "alpha", "2", "--cloud");
    settings("cloud:\n  ready: ops/cloud-setup.sh\n");
    await refused("ops/cloud-setup.sh, which cloud.ready names, is not there", "execute", "alpha", "2", "--cloud");
    repo.write("ops/cloud-setup.sh", "bun install\n");
    settings("cloud:\n  ready: ops/cloud-setup.sh\n");
    await refused("can't run in the cloud", "babysit", "alpha", "A", "--cloud");
    folder.write("src/half.ts", "half\n");
    await refused("1 file with unsaved edits in", "execute", "alpha", "2", "--cloud", "--note", "go on");
    folder.git("clean", "-fdq");
    for (const [answer, said] of refusals) expect(answer).toContain(said);
    expect(taken()).toEqual(NOTHING);
  }, REAL_GIT_MS);

  test("a crew with a number sends a ready phase there by itself, and only then stops older plugins", async () => {
    const number = (cloudWorkers: number) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((run) => ({ ...run, cloudWorkers })) } })));
    terminal = async () => ({ text: "Error: not logged in\n", end: { exit: 1 } });
    number(1);
    expect(writer()).toBe("2");
    const said = await tickCrew(root, ["--spec", "alpha"], crews, deps);
    expect(said).toContain("alpha 2 did not start in the cloud: claude --cloud ended without a session: Error: not logged in");
    expect(said).toContain(RESTART_THEM);
    expect([cloudRows().map(({ state, cloud }) => [state, cloud?.filled]), writer(), started.length]).toEqual([[["withdrawn", true]], "3", 1]);
    // The next test begins as if nobody had asked.
    number(0);
    await tickCrew(root, ["--spec", "alpha", "--no-launch"], crews, deps);
    valueOf(change(crews.hub, (db) => { db.run("DELETE FROM workers WHERE cloud IS NOT NULL"); db.run("UPDATE meta SET value = '2' WHERE key = 'min_writer'"); return { ok: true, value: undefined, events: "bookkeeping" }; }));
    started.length = 0;
  }, REAL_GIT_MS);

  test("a refused start gives the phase and its claim back at once", async () => {
    terminal = async () => ({ text: "Error: not logged in\n", end: { exit: 1 } });
    expect(await launch("execute", "alpha", "2", "--cloud")).toBe(`${RESTART_THEM}\ncrew launch: claude --cloud ended without a session: Error: not logged in`);
    expect(taken()).toMatchObject({ rows: 1, claims: 0, writer: "3" });
    expect(onOrigin("refs/spec-claims")).toBe("");
  }, REAL_GIT_MS);

  test("with every slot taken it still starts: claimed in its own name, from the phase's commit, with its brief", async () => {
    terminal = async () => ({ text: SAID, end: "enough" });
    folder.write("src/begun.ts", "begun\n");
    folder.commitAll("begun here");
    const base = folder.git("rev-parse", "HEAD");
    repo.git("-C", seat, "reset", "-q", "--hard", "main");
    expect(await launchWorker(seat, ["execute", "alpha", "2", "--cloud", "--note", "Look in src/b.ts"], crews, deps)).toBe("In the cloud: alpha 2 · https://claude.ai/code/session_01AbC\nWeekly Claude limit: not known");
    const row = cloudRows().at(-1)!, branch = row.cloud!.branch;
    expect(row).toMatchObject({ state: "started", host: "claude", cwd: realpathSync(folder.dir), branch: LANE, cloud: { base, session: "session_01AbC" } });
    expect(row.slot).toBeUndefined();
    expect(valueOf(claimsOf(crews.hub, crews.project))).toMatchObject([{ spec: "alpha", phase: "2", session: row.session, cwd: row.cwd }]);
    expect([onOrigin(`refs/heads/${branch}`), onOrigin(`refs/heads/${LANE}`)]).toEqual([`refs/heads/${branch} ${base}`, `refs/heads/${LANE} ${base}`]);
    const { argv, cwd } = started.at(-1)!;
    expect([argv[0], argv.at(-2), cwd]).toEqual(["claude", "--cloud", root]);
    // The overseer sat in a folder of its own, where Git brings nobody's settings.
    expect(seat).not.toBe(root);
    for (const part of [`git push origin HEAD:refs/heads/${branch}`, "- Look in src/b.ts", "2.3", "git merge --no-ff origin/main"]) expect(argv.at(-1)).toContain(part);
    expect(await launch("execute", "alpha", "2", "--cloud")).toContain("alpha 2 held · claimed by");
    expect(started).toHaveLength(2);
  }, REAL_GIT_MS);

  test("a phase that is built here moves: its worker is asked to hand off, and the tick that finds it gone starts it there", async () => {
    const edit = (change: (worker: Worker) => Worker) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map(change) } })));
    edit((worker) => worker.cloud && worker.state === "started" ? { ...worker, state: "ended", leftAt: Date.now(), closing: { ownCommits: 1 }, cloud: { ...worker.cloud, swept: true } } : worker);
    const here: Worker = { id: "here", project: crews.project, run: "crew", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: Date.now(), sentAt: Date.now(), state: "started", session: "c0ffee12", cwd: realpathSync(folder.dir), branch: LANE };
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, here] } })));
    const before = started.length;
    expect(await launch("execute", "alpha", "2", "--cloud", "--note", "Mind src/begun.ts")).toBe(`Moving alpha 2 to the cloud. The worker here saves and hands off first, then a tick starts it there.\n→ SendMessage "alpha execute 2": "${MOVE_NOW}"`);
    expect([started.length, crews.store.read().workers.find(({ id }) => id === "here")?.moveToCloud]).toEqual([before, { notes: ["Mind src/begun.ts"] }]);

    // It died with something unsaved. Nobody in the cloud can see that, and nobody starts here either.
    edit((worker) => worker.id === "here" ? { ...worker, state: "ended", leftAt: Date.now(), leftWhy: "handed off", closing: { ownCommits: 1 } } : worker);
    folder.write("src/half.ts", "half\n");
    const tick = () => tickCrew(root, ["--spec", "alpha"], crews, deps);
    expect(await tick()).toMatch(/Needs you: alpha 2 was moved to the cloud and can't start there: 1 file with unsaved edits in .* To go on here instead: crew launch execute alpha 2/);
    expect(started).toHaveLength(before);
    folder.git("clean", "-fdq");
    expect(await tick()).toContain("In the cloud: alpha 2 · https://claude.ai/code/session_01AbC\nWeekly Claude limit: not known");
    expect(started).toHaveLength(before + 1);
    expect(started.at(-1)!.argv.at(-1)).toContain("- Mind src/begun.ts");
    expect(cloudRows().at(-1)).toMatchObject({ state: "started", target: "2" });
  }, REAL_GIT_MS);

  test("its folder is deleted: it is made again, or its work could never come home and it could never end", async () => {
    const path = folder.dir;
    rmSync(path, { recursive: true });
    expect(await tickCrew(root, ["--spec", "alpha"], crews, deps)).toContain("was gone and was made again from its branch");
    expect([existsSync(join(path, "src/begun.ts")), folder.git("branch", "--show-current")]).toEqual([true, LANE]);
    expect(cloudRows().at(-1)?.state).toBe("started");
  }, REAL_GIT_MS);
});
