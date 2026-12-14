import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { listOutbox, outboxDir } from "../record/outbox";
import { RECORD_REF } from "../record/layout";
import type { BoardReaders } from "../runtime/codex/board-host";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedSelection } from "../runtime/codex/installed-selection";
import { installedPair } from "../runtime/codex/ownership-entry";
import type { TestRepo } from "./git-repo";
import { installedFixture, own as actors } from "./installed-writer-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";

const own = actors.codex;
const holder = { user: "spec-tests", host: hostname() };
const denied = { ok: false, reason: "No additional host reads permitted" } as const;

export function recordedGit(isolated: Runner) {
  const unexpected: string[] = [];
  const sends: string[] = [];
  const fault = { at: 0, lost: false };
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "view" && argv[3] === "feat/alpha")
      return { code: 1, stdout: "", stderr: "no pull requests found" };
    if (argv[0] !== "git") {
      unexpected.push(argv.join(" "));
      throw Error("Git only");
    }
    if (argv[1] === "push") {
      sends.push(argv.at(-1)!);
      if (sends.length === fault.at) {
        if (fault.lost) assert.equal(isolated.run(argv, options).code, 0);
        return { code: 1, stdout: "", stderr: "disconnected" };
      }
    }
    return isolated.run(argv, options);
  } };
  return { runner, unexpected, sends, fault };
}

function writers(repo: TestRepo, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const origin = claimOriginKey(gitAt(cwd, runner));
  assert(origin.ok && origin.value);
  const roots = { claude: join(realpathSync(repo.root), "peer"), codex: realpathSync(join(import.meta.dir, "../../../..")) };
  copyCandidateFiles(roots.claude);
  const asset = inspectCandidate(roots.claude);
  assert(asset.ok);
  const { version, revision } = asset.value;
  const f = installedFixture({ cwd, roots, version, revision }, "codex", installedSelection);
  f.initial.sessions = f.initial.sessions.filter(row => row.ref.source.runtime === "codex");
  f.project.holder = holder;
  const pair = installedPair({ cwd, runtime: "codex", revision, claudeRoot: roots.claude, codexRoot: roots.codex });
  assert(pair.ok);
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
    schemaVersion: 1, generation: crypto.randomUUID(), installations: pair.value, originKey: origin.value,
  }));
  return { cwd, f, executionPath: join(roots.codex, "skills/spec/SKILL.md") };
}

function boardSession(common: string, f: ReturnType<typeof installedFixture>) {
  const startDirs = new Map<string, string>();
  const claudeProcesses = new Map<string, { pid: number; procStart: string }>();
  return {
    own, common, holder, initial: f.initial, initialStartDirs: startDirs, initialClaudeProcesses: claudeProcesses,
    async refreshWorkspace() { return { ok: true, value: { snapshot: f.initial, startDirs, claudeProcesses } } as const; },
    async refreshSessions() { return { ok: true, value: f.initial } as const; },
    async read() { return denied; },
  };
}

export function boardCommands(repo: TestRepo, isolated: Runner) {
  const git = recordedGit(isolated);
  const { cwd, f, executionPath } = writers(repo, git.runner);
  const common = join(cwd, ".git");
  const stages: string[] = [];
  const selections = new Set<string>();
  const replyReads: string[] = [];
  const turn = { id: crypto.randomUUID(), request: "", question: "", answer: "" };
  const native = boardSession(common, f);
  const { sessions, readProject } = f.deps;
  assert(sessions && readProject);
  const env = { CODEX_THREAD_ID: own.id };
  const readers: BoardReaders = { ...f.deps, sessions, readProject, board: {
    cwd: () => cwd, socket: () => ["fixture"], runner: git.runner, env,
    readers: async (dir, runtime) => dir === cwd && runtime === "codex" ? { ok: true, value: native } : denied,
    async capture(input, stage) {
      stages.push(stage);
      if (stage === "reply" && !turn.answer) return denied;
      const originalTurn = turn.id;
      const selectionId = stage === "reply" ? originalTurn + "-reply" : originalTurn;
      selections.add(selectionId);
      f.selectionIds.codex = selectionId;
      const answer = () => {
        replyReads.push(selectionId);
        return stage === "reply" ? turn.answer : undefined;
      };
      return { ok: true, value: {
        executionPath, selectionId, originalTurn, binding: originalTurn,
        matchesQuestion: text => text === turn.question, matchesAnswer: text => text === answer(),
        matchesRequest: text => text === turn.request, readReply: async () => answer(),
        async completedBoardApproval() { return; }, async priorApproval() { return; },
        async refresh(signal) {
          if (turn.id !== originalTurn || input.cwd !== cwd || signal?.aborted) return denied;
          const row = await f.input.read(cwd, own.source, signal ?? new AbortController().signal);
          if (!row.ok) return denied;
          const session = row.value.sessions[0]!;
          for (const receipt of session.receipts) if (receipt.kind === "codex-skill" && "params" in receipt)
            receipt.params = { threadId: own.id, input: [{ type: "skill", name: "spec", path: executionPath }] };
          return { ok: true, value: session };
        },
      } };
    },
  } };
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const queue = () => listOutbox(outboxDir(common), [own.source]);
  return { ...git, selections, replyReads, stages, executionPath, readers, turn, remote, tip, queue, own, common, cwd, env };
}
