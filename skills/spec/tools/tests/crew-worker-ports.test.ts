import { expect, test } from "bun:test";
import { claudeOn } from "../commands/crew/worker-hosts";
import type { RunOptions } from "../core/run";
import { runAction } from "../core/run-action";
import { lookAfterAll } from "../crew/actions/tick";
import { tell } from "../crew/actions/message";
import { workerRow } from "../crew/actions/worker-row";
import type { LookAfterPorts } from "../crew/actions/look-after";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { knownWorker, workerPorts } from "../crew/worker-ports";
import { snapshotOf } from "../runtime/claude/snapshot";
import { claudeHostOf, CREW_NOW, fastCrewDeps, stoppedCodex, type Agent, type CrewDepsOverrides } from "./crew-fake-deps";
import { crewsInMemory } from "./simulator/crews-in-memory";
import { defaultClaudeHome } from "../sessions/live";
import { stubRunner, type CannedRuns } from "./stub-runner";

const NOW = CREW_NOW.getTime(), HOUR = 3_600_000;
const run: CrewRun = { id: "r1", project: "crm", commonDir: "/crm/.git", spec: "tags", overseer: "o1", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 0 };
const worker: Worker = { id: "w1", project: "crm", run: "r1", host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: NOW - HOUR, sentAt: NOW - HOUR,
  state: "started", slot: 1, cwd: "/trees/tags", branch: "feat/tags", launch: { head: "start", home: "/nonexistent-claude-home" }, session: "c0ffee12" };
const agent: Agent = { id: "c0ffee12", sessionId: "c0ffee12-full", cwd: "/trees/tags", name: "tags execute 1", kind: "background" };

const git: CannedRuns = [[["git", "rev-parse", "--verify", "--quiet", "refs/heads/feat/tags"], { stdout: "end\n" }], [["git", "rev-list", "--count", "--first-parent", "--no-merges", "start..end"], { stdout: "2\n" }],
  [["ps", "-axo", "pid=,pgid=,ppid=,lstart=,comm="], { stdout: `${process.pid} ${process.pid} 1 Mon Oct 12 21:00:00 2026 bun\n` }]];

function crewWith(row: Worker, agents: Agent[], more: CrewDepsOverrides = {}) {
  const deps = fastCrewDeps("/crm", { agents: () => ({ ok: true, value: agents }), gitAnswers: git, ...more });
  const store = crewsInMemory({ runs: [run], workers: [row] }, () => []);
  const ports = workerPorts({ deps, store, folderOf: () => "/crm", doneTasks: () => ["1.1"] });
  const unused = () => { throw Error("nothing is started here"); };
  const workers: LookAfterPorts = Object.assign(ports, { place: unused, request: unused, instructionsFor: unused });
  return { store, ports: workers, look: () => lookAfterAll({ store, by: "nobody", workers }), saved: () => store.read().workers[0]! };
}

test("a worker that finished gives its place back, with what it left in its branch and on the board", async () => {
  const { look, saved } = crewWith(worker, [{ ...agent, state: "done" }]);
  await look();
  expect(saved()).toMatchObject({ state: "ended", leftWhy: "not running (job finished)", closing: { endHead: "end", ownCommits: 2, doneTasks: ["1.1"] } });
});

test("nobody is given up while he works, or when this session can't see the others", async () => {
  const working = crewWith(worker, [{ ...agent, state: "working" }]);
  await working.look();
  expect(working.saved().state).toBe("started");
  // In a sandbox a session doesn't even find itself in Claude's list.
  const blind = crewWith(worker, []);
  expect((await blind.ports.liveness(worker)).kind).toBe("ended");
  const deps = fastCrewDeps("/crm", { env: { CLAUDE_CODE_SESSION_ID: "me-myself" } });
  deps.hosts = { ...deps.hosts, claude: claudeHostOf(() => snapshotOf({ jobs: new Map(), processes: [] }, CREW_NOW)) };
  const ports = workerPorts({ deps, store: blind.store, folderOf: () => "/crm", doneTasks: () => undefined });
  expect((await ports.liveness(worker)).kind).toBe("unknown");
});

test("a worker is asked for in the Claude folder it was started from", async () => {
  const elsewhere = { ...worker, launch: { home: "/work/.claude" } };
  const asked: string[] = [];
  const claudeAt = (home: string) => {
    asked.push(home);
    return claudeHostOf(() => snapshotOf({ jobs: new Map(), processes: [{ sessionId: "c0ffee12-full", jobId: "c0ffee12", state: "live" }] }, CREW_NOW));
  };
  const { look, saved } = crewWith(elsewhere, [], { claudeAt });
  await look();
  expect(saved().state).toBe("started");
  expect(new Set(asked)).toEqual(new Set(["/work/.claude"]));
});

test("Claude's commands work on the folder that was asked for", async () => {
  const folders: unknown[] = [];
  const run = async (_: readonly string[], options: RunOptions = {}) => {
    folders.push(options.env && "CLAUDE_CONFIG_DIR" in options.env ? options.env.CLAUDE_CONFIG_DIR : "as it is");
    return { code: 0, stdout: "", stderr: "" };
  };
  const mine = { CLAUDE_CONFIG_DIR: "/work/.claude" };
  for (const home of ["/work/.claude", "/other/.claude", defaultClaudeHome({})]) await claudeOn(stubRunner([]), mine, { run }, home).stop({ id: "c0ffee12", title: "tags execute 1" });
  expect(folders).toEqual(["as it is", "as it is", "/other/.claude", "/other/.claude", undefined, undefined]);
});

test("a start whose sender died is found again, and one that never was is given up", async () => {
  const { session: _, ...sent } = { ...worker, state: "uncertain" as const, sender: "text nobody can read" };
  const found = crewWith(sent, [{ ...agent, state: "working", createdAt: new Date(NOW - HOUR + 1000).toISOString() }]);
  await found.look();
  expect(found.saved()).toMatchObject({ state: "started", session: "c0ffee12" });
  const lost = crewWith(sent, []);
  await lost.look();
  expect(lost.saved()).toMatchObject({ state: "withdrawn", leftWhy: "it was sent and never arrived" });
  expect(lost.ports.isGone(lost.ports.me)).toBe(false);
});

test("Codex gets what proves its worker, and closes one that stopped", async () => {
  const codex: Worker = { ...worker, host: "codex", session: "codex-t1", thread: "t1", digest: "d1", turn: "turn1", shutdown: "s1", launch: { hold: true, revision: "2.101.0" } };
  const { assignment } = knownWorker(codex);
  expect(assignment).toMatchObject({ launchKey: "w1", firstTurn: "turn1", shutdown: "s1", words: ["execute", "tags", "1", "hold"] });
  expect([assignment?.accepts("d1"), assignment?.accepts("another")]).toEqual([true, false]);
  const { hosts } = fastCrewDeps("/crm");
  const { look, saved } = crewWith(codex, [], { hosts: { ...hosts, codex: stoppedCodex } });
  await look();
  expect(saved()).toMatchObject({ state: "ended", leftWhy: "not running (last turn finished)" });
});

test("a worker that was told something is known to its host by its short id", async () => {
  const ended: Worker = { ...worker, session: "c0ffee12-full", state: "ended", leftAt: NOW, closing: {} };
  const { store, ports } = crewWith(ended, [{ ...agent, state: "working" }]);
  const ran = await runAction(workerRow(store, "o1", "w1"), tell(ports, { text: "go on", resume: true }));
  expect(ran).toMatchObject({ kind: "waiting", reason: "only an ended session that is still listed can be woken" });
  expect(knownWorker(ended).id).toBe("c0ffee12");
});
