import { afterEach, beforeEach, describe, expect, test } from "bun:test";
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
import { openHub, read } from "../hub/open";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { crewDepsOn, type FakeCrewDeps } from "./crew-fake-deps";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";
import { ALPHA_PHASES, joinedRepo, recordPhase } from "./joined-repo";
import { sendsHere } from "./send-here";
import { cannedGh } from "./stub-runner";
import { arrival, captureCodex, changeAtCut, cloudLane, existingLane, integration, lane, mainMovesWhileRead, movedPhase, phase } from "./cloud-lane";
import "./dependent-cloud";
const REAL_GIT_MS = 30_000, LANE = "feat/alpha";
const SAID = "Created cloud session: alpha\nView: https://claude.ai/code/session_01AbC?from=cli&m=0\n";
const SETTINGS = (more: string) => `---\ndocs: main\nboard:\n  record: on\n${more}---\n`;
for (const codex of [true, false]) test(`${codex ? "Codex overseer" : "Claude override"} uses only Codex Cloud and keeps its own claim`, async () => {
  using it = cloudLane(false, codex);
  const { thread, calls } = captureCodex(it);
  const result = await it.launch(...codex ? [] : ["--cloud-provider", "codex"]);
  expect(calls, result).toEqual(["codex exec --cloud --json -"]);
  const [worker] = it.rows();
  expect(worker).toMatchObject({ host: "codex", state: "started", cloud: { session: thread, profile: { home: it.repo.root } } });
  expect(it.claims()).toMatchObject([{ session: worker!.session }]);
  expect(worker!.session).toStartWith("cloud-");
}, REAL_GIT_MS);

test("a Codex overseer can explicitly choose Claude Cloud", async () => {
  using it = cloudLane(false, true);
  expect(await it.launch("--cloud-provider=claude")).toContain("session_Lane");
  expect(it.sent).toHaveLength(1);
}, REAL_GIT_MS);
for (const cancel of [true, false]) test("zero-count move " + (cancel ? "cancelled before issue" : "returns after issue"), () => movedPhase(cancel), REAL_GIT_MS);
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
test("a dirty lane is refused, and one that conflicts with main starts with the merge left to its worker", async () => {
  using it = cloudLane();
  const folder = existingLane(it), shared = it.remote(integration), published = it.remote(lane);
  folder.write("prerequisite", "local");
  expect(await it.launch()).toContain("unsaved edits");
  folder.commitAll("local prerequisite");
  const local = folder.git("rev-parse", "HEAD"), result = await it.launch();
  expect(it.sent, result).toHaveLength(1);
  const { cloud: base, prompt } = it.sent[0]!;
  for (const tip of [local, published, shared]) expect(it.repo.git("merge-base", tip, base)).toBe(tip);
  expect(it.repo.git("merge-base", it.remote("main"), base)).not.toBe(it.remote("main"));
  expect([it.repo.git("show", base + ":prerequisite"), folder.git("status", "--porcelain"), it.remote(integration)]).toEqual(["local", "", shared]);
  for (const part of ["Merge main first", "`prerequisite`", "build on the new prerequisite"]) expect(prompt).toContain(part);
}, REAL_GIT_MS);

test("main can move while it is read and again before the cut", async () => {
  using it = cloudLane();
  const read = mainMovesWhileRead(it);
  changeAtCut(it, "main");
  const result = await it.launch();
  expect(it.sent, result).toHaveLength(1);
  expect(it.repo.git("merge-base", read(), it.sent[0]!.cloud)).toBe(read());
  expect(it.remote("main")).not.toBe(read());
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

test("a phase whose text is not in the lane starts with the text of this computer", async () => {
  using it = cloudLane();
  const folder = it.repo.addWorktree("existing", lane);
  folder.git("rm", "-q", phase);
  folder.commitAll("remove phase text");
  it.repo.write(phase, "# Phase 2\n\n**Goal:** written here and not published.\n");
  const result = await it.launch();
  expect(it.sent, result).toMatchObject([{ prompt: expect.stringContaining("written here and not published") }]);
}, REAL_GIT_MS);

test("deliberate retry after withdrawal keeps one claim and reconciles a lost reply on its own branch", async () => {
  using it = cloudLane(true);
  changeAtCut(it, "integration");
  expect(await it.launch()).toContain("changed on origin");
  expect(it.claims()).toHaveLength(0);
  it.fill();
  await it.tick(it.shared.dir);
  expect(it.sent).toEqual([]);
  const result = await it.launch();
  expect(it.rows().map(w => w.state), result).toEqual(["withdrawn", "uncertain"]);
  const retry = it.rows()[1]!, base = it.remote(lane);
  expect(it.sent).toMatchObject([{ phase: base, cloud: base, owner: retry.session, shared: it.remote(integration) }]);
  expect(it.claims()).toMatchObject([{ session: retry.session }]);
  expect(await it.launch()).toContain("already");
  const finish = arrival(it, retry.cloud!.branch);
  const settled = await it.tick();
  expect(it.rows().map(w => w.state), settled).toEqual(["withdrawn", "started"]);
  expect(it.rows()[1]?.cloud).toMatchObject({ base, session: "session_Lane" });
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
  beforeEach(() => {
    started.length = 0;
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
    const noClaude: AsyncRunner = { run: async (argv, options) => argv[0] === "claude" ? { code: 1, stdout: "", stderr: "not logged in" } : gh.run(argv, options) };
    deps = { ...crewDepsOn(isolatedRunner, { claudeHome, now: () => new Date(), env: { CLAUDE_CODE_SESSION_ID: "s-overseer" }, asyncRunner: noClaude,
      place: async () => ({ ok: true, value: { kind: "found", path, branch: LANE } }) }), seams: sendsHere(isolatedRunner) } as FakeCrewDeps;
    deps.hosts = { ...deps.hosts, "claude-cloud": cloud };
    crews = valueOf(projectCrews(valueOf(openHub()), root, isolatedRunner, () => Date.now()));
    const run: CrewRun = { id: "crew", project: crews.project, commonDir: crews.commonDir, spec: "alpha", overseer: "s-overseer", runner: "spec-tests", state: "running", workers: 1, babysitters: 1, startedAt: 0 };
    const elsewhere = [1, 2, 3, 4, 5, 6].map((slot): Worker => ({ id: `x${slot}`, project: "elsewhere", host: "codex", kind: "execute", spec: "other", target: String(slot), title: `other ${slot}`, madeAt: 0, state: "started", slot, session: `codex-${slot}` }));
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [run], workers: elsewhere } })));
  });
  afterEach(() => {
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
  const taken = () => ({ rows: cloudRows().length, claims: valueOf(claimsOf(crews.hub, crews.project)).length, onOrigin: onOrigin("refs/spec-claims") + onOrigin("refs/heads/cloud") + onOrigin(`refs/heads/${LANE}`), started: started.length, writer: writer() });
  const NOTHING = { rows: 0, claims: 0, onOrigin: "", started: 0, writer: "2" };
  test("automatic launch first stops older writers at claim", async () => {
    repo.write("ops/cloud-setup.sh", "bun install\n");
    settings("cloud:\n  ready: ops/cloud-setup.sh\n");
    valueOf(crews.store.change(all => ({ ok: true, value: { ...all, runs: all.runs.map(run => ({ ...run, cloudWorkers: 1 })) } })));
    terminal = async () => ({ text: "Error: not logged in\n", end: { exit: 1 } });
    expect(writer()).toBe("2");
    const said = await tickCrew(root, ["--spec", "alpha"], crews, deps);
    expect(said).toContain("alpha 2 did not start in the cloud: claude --cloud ended without a session: Error: not logged in");
    expect(said).toContain(RESTART_THEM);
    expect([cloudRows().map(({ state, cloud }) => [state, cloud?.filled]), writer(), started.length]).toEqual([[["withdrawn", true]], "3", 1]);
  }, REAL_GIT_MS);
  async function refusedAndRetried() {
    settings("");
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
    expect(crews.store.read().workers.filter(w => w.closing?.declined)).toHaveLength(1);

    terminal = async () => ({ text: "Error: not logged in\n", end: { exit: 1 } });
    expect(await launch("execute", "alpha", "2", "--cloud")).toBe(`${RESTART_THEM}\ncrew launch: claude --cloud ended without a session: Error: not logged in · Claude Code (cloud)`);
    expect(taken()).toMatchObject({ rows: 1, claims: 0, writer: "5" });
    expect(onOrigin("refs/spec-claims")).toBe("");
  }
  async function startedHere() {
    terminal = async () => ({ text: SAID, end: "enough" });
    folder.write("src/begun.ts", "begun\n");
    folder.commitAll("begun here");
    const begun = folder.git("rev-parse", "HEAD");
    repo.git("-C", seat, "reset", "-q", "--hard", "main");
    expect(await launchWorker(seat, ["execute", "alpha", "2", "--cloud", "--note", "Look in src/b.ts"], crews, deps)).toBe("In the cloud: alpha 2 · Claude Code (cloud) · https://claude.ai/code/session_01AbC\nWeekly Claude limit: not known");
    const row = cloudRows().at(-1)!, branch = row.cloud!.branch, base = folder.git("rev-parse", "HEAD");
    for (const tip of [begun, repo.git("rev-parse", "main")]) expect(repo.git("merge-base", tip, base)).toBe(tip);
    expect(row).toMatchObject({ state: "started", host: "claude", cwd: realpathSync(folder.dir), branch: LANE, cloud: { base, session: "session_01AbC" } });
    expect(row.slot).toBeUndefined();
    expect(valueOf(claimsOf(crews.hub, crews.project))).toMatchObject([{ spec: "alpha", phase: "2", session: row.session, cwd: row.cwd }]);
    expect([onOrigin(`refs/heads/${branch}`), onOrigin(`refs/heads/${LANE}`)]).toEqual([`refs/heads/${branch} ${base}`, `refs/heads/${LANE} ${base}`]);
    const { argv, cwd } = started.at(-1)!;
    expect([argv[0], argv.at(-2), cwd]).toEqual(["claude", "--cloud", root]);
    expect(seat).not.toBe(root);
    for (const part of [`git push origin HEAD:refs/heads/${branch}`, "- Look in src/b.ts", "2.3", "git merge --no-ff origin/main"]) expect(argv.at(-1)).toContain(part);
    expect(await launch("execute", "alpha", "2", "--cloud")).toContain("already");
    expect(started).toHaveLength(2);
  }
  test("refusal, named retry, handoff and checkout recovery", async () => {
    await refusedAndRetried();
    await startedHere();
    const edit = (change: (worker: Worker) => Worker) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map(change) } })));
    edit((worker) => worker.cloud && worker.state === "started" ? { ...worker, state: "ended", leftAt: Date.now(), closing: { ownCommits: 1 }, cloud: { ...worker.cloud, swept: true } } : worker);
    const here: Worker = { id: "here", project: crews.project, run: "crew", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: Date.now(), sentAt: Date.now(), state: "started", session: "c0ffee12", cwd: realpathSync(folder.dir), branch: LANE };
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, here] } })));
    const before = started.length;
    expect(await launch("execute", "alpha", "2", "--cloud", "--note", "Mind src/begun.ts")).toBe(`Moving alpha 2 to the cloud. The worker here saves and hands off first, then a tick starts it there.\n→ SendMessage "alpha execute 2": "${MOVE_NOW}"`);
    expect([started.length, crews.store.read().workers.find(({ id }) => id === "here")?.moveToCloud]).toEqual([before, { notes: ["Mind src/begun.ts"], destination: { host: "claude", home: deps.claudeHome } }]);
    edit((worker) => worker.id === "here" ? { ...worker, state: "ended", leftAt: Date.now(), leftWhy: "handed off", closing: { ownCommits: 1 } } : worker);
    folder.write("src/half.ts", "half\n");
    const tick = () => tickCrew(root, ["--spec", "alpha"], crews, deps);
    expect(await tick()).toMatch(/Needs you: alpha 2 was moved to the cloud and can't start there: 1 file with unsaved edits in .* To go on here instead: crew launch execute alpha 2/);
    expect(started).toHaveLength(before);
    folder.git("clean", "-fdq");
    expect(await tick()).toContain("In the cloud: alpha 2 · Claude Code (cloud) · https://claude.ai/code/session_01AbC\nWeekly Claude limit: not known");
    expect(started).toHaveLength(before + 1);
    expect(started.at(-1)!.argv.at(-1)).toContain("- Mind src/begun.ts");
    expect(cloudRows().at(-1)).toMatchObject({ state: "started", target: "2" });
    const path = folder.dir;
    rmSync(path, { recursive: true });
    expect(await tickCrew(root, ["--spec", "alpha"], crews, deps)).toContain("was gone and was made again from its branch");
    expect([existsSync(join(path, "src/begun.ts")), folder.git("branch", "--show-current")]).toEqual([true, LANE]);
    expect(cloudRows().at(-1)?.state).toBe("started");
  }, 120_000);
});
