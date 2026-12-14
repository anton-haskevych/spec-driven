import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { basename } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { readOriginClaims } from "../claims/remote-read";
import { managedOwnership } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import { validateRecordDoc } from "../plan/kinds";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { boardCommands } from "./board-command-fixture";
import { claimDeps } from "./claims-managed-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { laneCommands, seedLane } from "./lane-seed";
import { transport } from "./publication-transport";
import { sessionDoc } from "./record-factories";
import type { PhaseRunners } from "./shared-phase-fixture";
import { cannedGh } from "./stub-runner";

const holder = { user: "spec-tests", host: hostname() };
const spec = "alpha";
type Actor = ReturnType<typeof boardCommands>;

async function register(f: Actor, branch: string) {
  const { cwd, runner, own } = f;
  const claims = claimDeps(cwd, runner, true, own);
  const taken = await managedOwnership(cwd, { action: "take", spec, phase: "1" }, {
    ...claims, holder, verifyWriter: verify => verify(), async read() {
      const state = await claims.read();
      if (state.ok) {
        state.value.worktrees.forEach(tree => tree.branch = branch);
        state.value.snapshot.coverage = [own.source, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" }));
      }
      return state;
    },
  });
  assert(taken.ok, JSON.stringify(taken));
  const records = gitRecordPort(gitAt(cwd, runner));
  assert(records);
  const doc = sessionDoc({ ref: own, host: holder.host, who: holder.user, mode: "execute", spec, branch,
    tree: basename(cwd), planVersion: 1 });
  const stamp = await writeRecord(records, () => ({ ops: [{ op: "create", path: sessionDocPath(own), doc }] }),
    { validate: validateRecordDoc });
  assert.equal(stamp.kind, "landed");
}

function observed(f: Actor, runners: PhaseRunners) {
  const { runner, cwd, readers: { board } } = f;
  let replies = 0;
  const forbidden = () => { replies++; throw Error("unexpected lane approval"); };
  const read: typeof board.readers = async (dir, runtime) => {
    const result = await board.readers(dir, runtime);
    if (!result.ok) return result;
    const { initial } = result.value;
    const legacySource = CLAUDE_CODE_SOURCE;
    return { ok: true, value: { ...result.value, async read() {
      const state = await loadRuntimeBoardInputs(cwd, { local: false }, {
        runner, asyncRunner: cannedGh({ run(argv, options) {
          assert.equal(argv[0], "git");
          return runners.asyncRunner.run(argv, options);
        } }, [[["gh"], { stdout: "[]" }]]), legacySource,
        remote: { holder, legacySource: () => legacySource, read: readOriginClaims(runner) },
        readers: initial.coverage.map(({ source }) => ({ source, read: async () => ({
          sessions: initial.sessions.filter(s => s.ref.source.runtime === source.runtime),
          coverage: initial.coverage.filter(row => row.source.runtime === source.runtime),
        }) })),
      });
      return state.ok ? { ok: true, value: { ...state.value, snapshot: initial, startDirs: new Map(), claudeProcesses: new Map() } } : state;
    } } };
  };
  const capture: typeof board.capture = async (...args) => {
    const result = await board.capture(...args);
    if (result.ok) Object.assign(result.value, { priorApproval: forbidden, matchesQuestion: forbidden, matchesAnswer: forbidden });
    return result;
  };
  return { replies: () => replies, board: { ...board, readers: read, capture } };
}

function incoming(other: WorkingCopy) {
  return function advance(ref: string, path: string) {
    other.git("fetch", "-q", "origin");
    other.git("checkout", "-q", "-B", ref, "origin/" + ref);
    other.write(path, "other lane");
    other.commitAll("incoming");
    other.git("push", "-q", "origin", ref);
  };
}

export async function laneFixture({ repo, other }: { repo: TestRepo; other: WorkingCopy }, runners: PhaseRunners, policy: "main" | "branch", done = false) {
  const wire = transport(runners.runner);
  const checks: { task: string; head: string; tree: string; code: number }[] = [];
  const replies: string[] = [];
  const hooks = { beforeSend() {}, afterPrepare() {}, failAt: 0 };
  const commands = laneCommands(spec);
  const flags = { missing: false, dirty: false, snapshots: 0 };
  const { branch, specBranch } = seedLane(repo, runners, spec, policy, done);
  repo.git("push", "-q", "origin", branch);
  const f = boardCommands(repo, { run(argv, opts) {
    if (argv.includes("commit-tree")) flags.snapshots++;
    if (flags.missing && argv.includes("user.useConfigOnly=true")) return { code: 1, stdout: "", stderr: "missing actor" };
    const task = [...commands].find(([, args]) => JSON.stringify(args) === JSON.stringify(argv))?.[0];
    if (task) {
      const head = repo.git("rev-parse", "HEAD");
      const tree = repo.git("rev-parse", "HEAD^{tree}");
      if (flags.dirty) repo.write("dirty", "gate effect");
      const result = hooks.failAt === checks.length + 1
        ? { code: 1, stdout: "", stderr: "gate failed" } : wire.runner.run(argv, opts);
      checks.push({ task, head, tree, code: result.code });
      return result;
    }
    const send = argv[1] === "push" && argv.includes("--atomic") && !argv.some(arg => arg.startsWith(":"));
    if (send) hooks.beforeSend();
    const result = wire.runner.run(argv, opts);
    if (argv[1] === "merge" && !result.code) hooks.afterPrepare();
    if (send) replies.push(result.stdout);
    return result;
  } });
  await register(f, branch);
  const advance = incoming(other);
  advance(specBranch, "src/new.txt");
  const { replies: approvalReads, board } = observed(f, runners);
  const lane = { entryTurn: "entry", origin: realpathSync(repo.origin), commands };
  const call = async () => {
    const result = await runCoordinationRequest(f.turn.request.split(" "), { ...f.readers, board, lane });
    assert.deepEqual(f.unexpected, []);
    assert.equal(approvalReads(), 0);
    assert(!f.stages.includes("reply"));
    return result;
  };
  function start(id: string, action = "publish-lane") {
    Object.assign(f.turn, { request: action + (action === "release" ? " alpha 1" : " alpha"), id, question: "", answer: "" });
  }
  const head = () => repo.git("rev-parse", "HEAD");
  const refs = () => f.remote("show-ref");
  return { ...f, ...wire, repo, lane, start, call, checks, hooks, replies, head, refs, flags, advance, branch, specBranch };
}
