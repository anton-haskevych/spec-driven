import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewPass } from "../../commands/crew/tick-crew";
import { crewBoards } from "../../commands/crew/observe-board";
import type { Runner } from "../../core/run";
import type { CrewDeps } from "../../crew/deps";
import { projectCrews } from "../../crew/project-crews";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import { readClaudeWorkers } from "../../runtime/claude/workers";
import { claudeIn } from "../crew-fake-deps";
import { valueOf } from "../hub-fixture";
import { manyFolders } from "../many-folders";

const SPECS = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"];
const PROCESS_START = "Thu Oct  1 22:53:33 2026";
const LONG_AGO = "2026-10-01T00:00:00Z";

type Folders = ReturnType<typeof manyFolders>;

// Session files as Claude writes them. The test's own process stands for all of them, because it runs for sure.
function claudeFiles({ root }: Folders) {
  const home = join(root, "claude");
  return {
    runs(sessionId: string) {
      writeFileSync(join(home, "sessions", `${sessionId}.json`), JSON.stringify({ pid: process.pid, sessionId, cwd: root, procStart: PROCESS_START, updatedAt: LONG_AGO, status: "busy" }));
    },
    job(id: string, state: "working" | "done") {
      mkdirSync(join(home, "jobs", id), { recursive: true });
      writeFileSync(join(home, "jobs", id, "state.json"), JSON.stringify({ sessionId: `${id}-1`, name: id, state, updatedAt: LONG_AGO }));
    },
  };
}

function crewOf(at: Folders, spec: string, workers: number, n: number) {
  const overseer = `overseer-${n}`, files = claudeFiles(at);
  let asked = 0;
  // Every tick is a process of its own, so no crew knows what another one asked `ps`.
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "ps") return at.deps.runner.run(argv, options);
    asked++;
    const isList = argv.includes("-axo");
    return { code: 0, stderr: "", stdout: isList ? `${process.pid} ${process.pid} 1 ${PROCESS_START} bun\n` : `${process.pid} ${PROCESS_START}\n` };
  } };
  const deps: CrewDeps = { ...at.deps, runner, env: { CLAUDE_CODE_SESSION_ID: overseer } };
  deps.hosts = { ...at.deps.hosts, claude: claudeIn(() => deps, () => readClaudeWorkers(deps.claudeHome, runner, deps.now())) };
  const crews = valueOf(projectCrews(at.hub, at.root, runner, at.now)), { project, commonDir } = crews;
  const run: CrewRun = { id: `crew-${n}`, project, commonDir, spec, overseer, runner: "spec-tests", state: "running", workers, babysitters: 1, startedAt: 0 };
  // One more has ended since the last tick, and what became of it is asked anew.
  const rows = Array.from({ length: workers + 1 }, (_, k): Worker => {
    const id = `${n}${k}`.padStart(8, "a"), isDone = k === workers;
    files.job(id, isDone ? "done" : "working");
    if (!isDone) files.runs(`${id}-1`);
    return { id, project, run: run.id, host: "claude", kind: "execute", spec, target: `${k + 1}`, title: `${spec} execute ${k + 1}`, madeAt: 0, sentAt: 1, state: "started", session: id, cwd: `/w/${4 * n + k}` };
  });
  files.runs(overseer);
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [...all.runs, run], workers: [...all.workers, ...rows] } })));
  return {
    async tick() {
      asked = 0;
      const result = await crewPass({ root: at.root, crews, deps, run: run.id, by: overseer, background: true, noLaunch: true, boards: crewBoards(at.root, deps) });
      expect(result.kind).toBe("scheduled");
      return asked;
    },
  };
}

// Their first tick at the same moment, and another one 70 s later when main has moved.
async function ticksOf(count: number, workers: number) {
  using at = manyFolders(40, SPECS);
  // Whoever holds the other claims is at work too.
  for (let n = 0; n < 18; n++) claudeFiles(at).runs(`worker-${n}`);
  const crews = SPECS.slice(0, count).map((spec, n) => crewOf(at, spec, workers, n));
  const ps: number[] = [];
  const together = () => at.during(async () => { ps.push(...await Promise.all(crews.map((crew) => crew.tick()))); });
  const first = await together();
  at.later(70);
  at.mainMoves();
  const next = await together(), looks = at.looks.length;
  const behind = await at.during(at.lookBehind);
  return { first, next, looks, behind: behind.statuses.length, ps: Math.max(...ps) };
}

test("eight crews that tick at once search no more than one, and none of them asks who runs once per worker", async () => {
  const one = await ticksOf(1, 1);
  for (const all of [one, await ticksOf(8, 3)]) {
    // The main folder and the 40 others, whoever comes first. Then nobody, and eight in the one process behind them.
    expect([all.first.statuses.length, new Set(all.first.statuses).size]).toEqual([41, 41]);
    expect(all.next.statuses).toEqual([]);
    expect(all.next.history).toBe(one.next.history);
    expect(all.first.history).toBe(one.first.history);
    expect(all).toMatchObject({ looks: 1, behind: 8 });
    expect(all.ps).toBeLessThanOrEqual(2);
    expect(all.first.other).toBeLessThanOrEqual(8 * one.first.other);
    expect(all.next.other).toBeLessThanOrEqual(8 * one.next.other);
  }
});
