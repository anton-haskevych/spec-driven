import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { joinedActivity } from "../board/joined-activity";
import { gitAt } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import type { WorkerRun } from "../crew/worker-authority";
import type { WorkerControlPort } from "./support/crew/worker-control";
import type { WorkerHandle } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { prBranch } from "../plan/docs/pr-doc";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { RECORD_REF } from "../record/layout";
import { directRecordTip, gitRecordPort } from "../record/ref";
import { readRecordSnapshot, type RecordView } from "../record/view";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runCrewStatus, type CrewStatusPorts } from "./support/runtime/codex/crew-status";
import { singleRun } from "./support/runtime/codex/crew-worker-read";
import type { SessionSnapshot } from "../runtime/sessions";
import { unchangedWriterOrigin } from "../runtime/writer-state";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { baseRef, boardInputs, specFixture, workspaceView } from "./board-factories";
import { observer } from "./crew-observer-fixture";
import { runtimeSession } from "./runtime-claim-factories";

export interface StatusTrial {
  expected: WorkerRun;
  workers: WorkerHandle[];
  fault?: "controller" | "drift" | "turn" | "offline" | "coverage";
}

const spec = "alpha";
const cwd = realpathSync.native(process.cwd());
const attempts: string[] = [];
const samples: string[] = [];
const runner: Runner = {
  run(argv, options) {
    const reads = ["rev-parse", "ls-remote", "ls-tree", "cat-file", "for-each-ref", "symbolic-ref -q", "remote get-url",
      "--no-optional-locks worktree list", "-c user.useConfigOnly=true -c user.email=spec-driven@invalid var"];
    if (!reads.some(read => argv.join(" ").startsWith("git " + read + " "))) {
      attempts.push("unexpected command");
      throw Error("unexpected command");
    }
    return systemRunner.run(argv, options);
  },
};
const git = gitAt(cwd, runner);

function project(user: string) {
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  const origin = git.out(["remote", "get-url", "origin"]);
  const tip = git.out(["rev-parse", "origin/main"]);
  const trees = loadProtectedWorkspaces(git);
  if (!assets.ok || !trees.ok || !tip.ok || !origin.ok) throw Error("missing status fixtures");
  const base = { branch: "main", head: tip.value, url: origin.value };
  const choices = ["A", "B"].map((group, i) => {
    const branch = prBranch(spec, group);
    const tree = trees.value.find(t => t.branch === branch)!;
    return { target: { spec, kind: "execute" as const, id: String(i + 1) },
      owner: user, hold: false, assignment: { path: tree.path, branch, head: tree.head, base } };
  });
  const installation = { source: LOCAL_CODEX, ...assets.value, skill: join(assets.value.root, "skills/spec/SKILL.md") };
  return { choices, worktrees: trees.value, base, installation };
}

function sessions({ expected, workers, fault }: StatusTrial): SessionSnapshot {
  return {
    sessions: [runtimeSession(expected.owner.session, { cwd, status: "busy" }),
      ...workers.map(({ session, reservation }) => runtimeSession(session, {
        cwd: reservation.cwd, status: reservation.slot === 1 ? "idle" : "busy",
      }))],
    coverage: [{ source: LOCAL_CODEX, state: "complete" }, fault === "coverage"
      ? { source: CLAUDE_CODE_SOURCE, state: "unavailable", reason: "fixture failure" }
      : { source: CLAUDE_CODE_SOURCE, state: "complete" }],
  };
}

function boardSample(view: RecordView, trial: StatusTrial, { base, worktrees, choices }: ReturnType<typeof project>) {
  const plans = planSourceOf({ kind: "read", live: true, view });
  const joined = plans.joined(spec)!;
  const alpha = specFixture(spec, { meta: { owner: trial.expected.owner.user } });
  alpha.node.specBranch = joined.spec.specBranch;
  alpha.node.phases = plans.marks(spec)!;
  alpha.state = joinedSpecState(alpha.node.spec, () => undefined, joined);
  const checkout = specLayout(alpha.state, alpha.node.specBranch);
  const board = boardInputs([alpha], {
    base: baseRef({ sha: base.head }), plans, currentPath: cwd, prs: { ok: true, value: [] },
    prDocs: new Map([[spec, plans.prs(spec)!]]), joinedActivity: joinedActivity([joined], worktrees, plans.prs),
    workspaces: worktrees.map(tree => workspaceView(tree.path, [], tree)), worktreePaths: worktrees.map(t => t.path),
  });
  const { sessions: _sessions, claims: _claims, ownSessionId: _id, ...inputs } = board;
  return {
    checkouts: choices.map(({ assignment }) => ({ assignment, clean: true, checkout })),
    inputs: { ...inputs, snapshot: sessions(trial), claims: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set<string>(),
      local: [], remote: [], documents: [], remoteDocuments: [], baseStates: board.states, worktrees },
  };
}

function recordingReader(trial: StatusTrial, repo: ReturnType<typeof project>): CrewStatusPorts["read"] {
  const { expected, fault } = trial;
  return async (sample, verify, target) => {
    samples.push(sample);
    if (target) attempts.push("reservation");
    const stale = { ok: false, reason: "stale fixture" } as const;
    if (target || !verify().ok) return stale;
    const port = gitRecordPort(git);
    const tracked = directRecordTip(git);
    const run = singleRun(cwd, runner, spec);
    if (!port || tracked?.kind !== "at" || !run || !unchangedWriterOrigin(git, [tracked.sha + "\t" + RECORD_REF])) return stale;
    const view = readRecordSnapshot(port, tracked.sha);
    if (!view.ok || !verify().ok) return stale;
    const controller = fault === "controller" ? { ...expected, generation: "other" } : expected;
    const identity = fault === "drift" && samples.length === 2 ? "changed" : view.value.version(sessionDocPath(expected.owner.session))!;
    return { ok: true, value: {
      sample, version: run.version, controllers: [controller], current: expected, caller: expected.owner, coverage: "complete",
      registry: { tip: tracked.sha, identity },
      run: run.run, state: "running", caps: run.run.caps, held: [], otherRuns: [], otherRepositoryReservations: [], legacy: [],
      now: new Date(), installations: [repo.installation], projectShip: "auto", ...boardSample(view.value, trial, repo),
    } };
  };
}

function recordingObserver(handle: WorkerHandle, fault: StatusTrial["fault"]) {
  const first = handle.reservation.slot === 1;
  const sample = first ? { attention: "input" } as const : { activity: "running" } as const;
  const seen = first && fault === "turn" ? { ...handle, turn: "different" } : handle;
  const { port, calls } = first && fault === "offline" ? observer(seen) : observer(seen, sample);
  const guarded: WorkerControlPort = {
    ...port,
    async control(request) {
      attempts.push(request.action);
      throw Error("unexpected control");
    },
  };
  return { guarded, calls, handle };
}

async function readStatus(trial: StatusTrial) {
  const { expected } = trial;
  const repo = project(expected.owner.user);
  const records = trial.workers.map(handle => recordingObserver(handle, trial.fault)).reverse();
  const context = { projectDir: cwd, expected, runner, sharedMachineDir: expected.repository };
  const status = await runCrewStatus(Bun.argv.slice(2), context, {
    capacity: {
      async observe(sample, scope) {
        return { sample, machine: expected.owner.machine, complete: true, roster: "[]",
          live: { snapshot: sessions(trial), startDirs: new Map(), claudeProcesses: new Map() },
          repositories: (scope?.repositories ?? []).map(repository => ({ repository, launches: [], registrations: [], claims: [], jobs: [] })) };
      },
      current: async () => true,
    },
    choices: repo.choices, read: recordingReader(trial, repo), observers: records.map(r => r.guarded),
  }, repo.installation);
  const observed = records.flatMap(({ calls, handle }) => calls.map(call =>
    isDeepStrictEqual(call, handle) ? handle.reservation.slot : "wrong handle"));
  console.error(JSON.stringify({ samples: samples.length, distinct: new Set(samples).size, observed, attempts }));
  if (status.ok) console.log(status.value);
  else { console.error(status.reason); process.exitCode = 1; }
}

if (import.meta.main) await readStatus(await Bun.stdin.json());
