import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { dispatchForSession } from "../commands/crew/arriving-worker";
import { systemPlaceDeps } from "../commands/trees";
import { takeTurn } from "../crew/coordinator-turn";
import type { CrewDeps } from "../crew/deps";
import { workersOf } from "../crew/read-workers";
import { run } from "../dispatch";
import { snapshotOf, type ClaudeJob, type ClaudeProcess } from "../runtime/claude/snapshot";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { claudeIn, crewDepsOn } from "./crew-fake-deps";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";
import { claudeRow, reservation, runNote } from "./move/old-crew-files";
import { cannedGh } from "./stub-runner";

let repo: TestRepo | undefined;
afterEach(() => { repo?.cleanup(); repo = undefined; });

const OLD = "0ldc0de1-1234-4567-8912-123456789abc";
const sessionOf = (n: number) => `dead000${n}-1234-4567-8912-123456789abc`;

function twoPhases(): TestRepo {
  const made = repoWithOrigin("crew-tick-");
  const root = "docs/specs/alpha";
  made.write(`${root}/CLAUDE.md`, "---\nstatus: active\n---\n");
  made.write(`${root}/reviews/plan.md`, "Reviewed");
  made.write(`${root}/ledger/INDEX.md`, "# Ledger Index (layout v1)\n");
  made.write(`${root}/progress.md`, "# Alpha\n\n## Phases\n- [ ] Phase 1 — Draft → `phases/phase-1.md`\n- [ ] Phase 2 — Print → `phases/phase-2.md`\n");
  made.write(`${root}/phases/phase-1.md`, "---\nneeds: []\n---\n# Phase 1\n\n- [ ] draft\n");
  made.write(`${root}/phases/phase-2.md`, "---\nneeds: []\n---\n# Phase 2\n\n- [ ] print\n");
  made.commitAll("a plan with two phases");
  made.git("push", "-q", "origin", "main");
  return made;
}

// A computer with one repository and a Claude that starts what it is told to. Everything else is real.
function computer(at: TestRepo) {
  const root = realpathSync(at.dir), hub = hubFolder();
  const jobs = new Map<string, ClaudeJob>(), processes: ClaudeProcess[] = [{ sessionId: OWN, state: "live" }];
  let now = Date.parse("2026-12-24T08:00:00Z"), sent = 0;
  const told: string[] = [];
  const claude = (argv: readonly string[], cwd = root) => {
    if (argv[1] !== "--bg") return { code: 0, stdout: "2.1.400", stderr: "" };
    const sessionId = sessionOf(++sent), id = sessionId.slice(0, 8), name = argv[argv.indexOf("-n") + 1] ?? "";
    jobs.set(id, { sessionId, settled: false, updatedAt: new Date(now).toISOString(), createdAt: new Date(now).toISOString(), name, cwd });
    processes.push({ sessionId, jobId: id, state: "live", name, cwd });
    return { code: 0, stdout: `backgrounded · ${id} · ${name}`, stderr: "" };
  };
  const runner: CrewDeps["runner"] = { run: (argv, options) => argv[0] === "claude" ? claude(argv, options?.cwd) : argv[0] === "gh" ? { code: 0, stdout: "[]", stderr: "" } : isolatedRunner.run(argv, options) };
  const git = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);
  const asyncRunner: CrewDeps["asyncRunner"] = { run: async (argv, options) => argv[0] === "claude" ? claude(argv, options?.cwd) : git.run(argv, options) };
  mkdirSync(join(at.root, "claude/sessions"), { recursive: true });
  // Somebody else is the coordinator, so no tick starts one.
  valueOf(takeTurn(hub.open(), "test", now + 24 * 60 * 60_000));
  // It moves on with every look, because the look that confirms a start has to read the remote after the first one.
  const world = { runner, asyncRunner, claudeHome: join(at.root, "claude"), now: () => new Date(++now) };
  function as(session: string, cwd: string) {
    const deps: CrewDeps = crewDepsOn(runner, { ...world, env: { CLAUDE_CODE_SESSION_ID: session }, sessions: [liveSession({ sessionId: session, cwd, status: "busy" })],
      place: (spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(root, { ...systemPlaceDeps(), ...world, env: {}, home: at.root })) });
    deps.hosts = { ...deps.hosts, claude: claudeIn(() => deps, () => snapshotOf({ jobs, processes }, new Date(now))) };
    return (words: string) => dispatchForSession(cwd, words.split(" "), (given) => run(words.split(" "), cwd, given), deps, { folder: hub.root, tell: (line) => told.push(line) });
  }
  return {
    root, told, as, hub,
    common: join(root, ".git"),
    workers: () => valueOf(workersOf(join(root, ".git"), hub.root)),
    later(minutes: number) { now += minutes * 60_000; },
    end(session: string) {
      processes.splice(processes.findIndex(({ sessionId }) => sessionId === session), 1);
      const job = jobs.get(session.slice(0, 8));
      if (job) job.settled = true;
    },
  };
}

test("a crew in old files moves, starts a phase, hears its end and starts the next one", async () => {
  const at = repo = twoPhases();
  const c = computer(at);
  try {
    const crew = (name: string) => `.git/spec-board/crew/${name}`;
    at.write(crew("run.md"), runNote({ spec: "", overseer: OWN }).replace("spec: \n", ""));
    at.write(crew("reservations.json"), JSON.stringify({ schemaVersion: 1, workers: [claudeRow(reservation(c.common, { launchKey: "old", run: "run.md", spec: "beta", id: "9", cwd: join(at.root, "gone"), dispatchedAt: "2026-12-24T07:00:00Z" }), OLD)] }));
    const overseer = c.as(OWN, c.root);

    expect(await overseer("crew tick")).toContain("alpha execute 1");
    expect(c.told).toEqual(["Moved to the hub. Restart the other open sessions."]);
    expect(existsSync(join(at.dir, crew("reservations.json")))).toBeFalse();
    const [old, first] = c.workers();
    expect([old, first]).toMatchObject([{ id: "old", state: "ended" }, { target: "1", state: "started", slot: 1 }]);

    const lane = first!.cwd!;
    const worker = c.as(sessionOf(1), lane);
    expect(await worker("claim take alpha 1")).toContain("claim: took alpha phase 1");
    expect(c.workers()[1]).toMatchObject({ session: sessionOf(1), claimedAt: expect.any(Number) });
    expect(await c.as("somebody", c.root)("claim take alpha 1")).toContain("claim refused");
    expect(await worker("phase tick alpha 1 #1")).toContain("Phase 1 complete");
    isolatedRunner.run(["git", "commit", "-qam", "the draft"], { cwd: lane });
    expect(await worker("push")).toContain("feat/alpha");
    expect(await worker("claim release alpha 1")).toContain("released alpha phase 1");
    c.end(sessionOf(1));
    c.later(10);

    const next = await overseer("crew tick");
    expect(next).toContain("alpha execute 1");
    expect(next).toContain("alpha execute 2");
    expect(c.workers().slice(1)).toMatchObject([{ target: "1", state: "ended", closing: { ownCommits: 1 } }, { target: "2", state: "started", cwd: lane, slot: 1 }]);
  } finally { c.hub[Symbol.dispose](); }
}, 30_000);
