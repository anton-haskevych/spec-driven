import { existsSync } from "node:fs";
import { join } from "node:path";
import { workersOf } from "../crew/read-workers";
import { nameOf, occupies } from "../crew/rules/crews";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { writeRefusal } from "../runtime/write-guard";
import type { Result } from "../core/result";
import { loadSessionProcesses, type LiveSession } from "../sessions/live";
import { mayMissSessions, ownSessionId } from "../sessions/own";
import { verifySessionProcesses } from "../sessions/proc-starts";
import { procStartDirs } from "../sessions/procfs";
import { canonicalPath } from "../workspaces/list";
import { treeOccupant } from "./find";
import { openInBoth } from "./open-sessions";
import type { PlaceDeps } from "./place";
import type { PruneCandidate } from "./prune-rules";

type Asked = Pick<PlaceDeps, "runner" | "claudeHome" | "env">;
type CodexSessions = Awaited<ReturnType<NonNullable<PlaceDeps["codexSessions"]>>>;

// Codex was asked before, because it can't answer at once.
export function pruneSessions({ claudeHome, runner, env }: Asked, codex: CodexSessions | undefined): Result<LiveSession[]> {
  const own = ownSessionId(env);
  const hasClaude = existsSync(join(claudeHome, "sessions")) || !mayMissSessions(own);
  return openInBoth(hasClaude ? loadSessionProcesses(claudeHome, verifySessionProcesses(runner), procStartDirs()) : { ok: true, value: [] }, codex, own);
}

function unchangedTree(git: Git, candidate: PruneCandidate): boolean {
  const listed = git.run(["--no-optional-locks", "worktree", "list", "--porcelain", "-z"]);
  if (listed.code !== 0 || !listed.stdout.endsWith("\0\0")) return false;
  const records = listed.stdout.split("\0\0").filter(Boolean);
  const target = "worktree " + candidate.path;
  const matching = records.filter((row) => row.startsWith(target + "\0"));
  if (matching.length !== 1 || matching[0] === records[0]) return false;
  const [, head, ref, ...rest] = matching[0]!.split("\0");
  const expected = candidate.branch ? "branch refs/heads/" + candidate.branch : "detached";
  return head === "HEAD " + candidate.head && ref === expected && !rest.length;
}

function unchangedBranch(git: Git, candidate: PruneCandidate): boolean {
  if (!candidate.branch) return false;
  const ref = "refs/heads/" + candidate.branch;
  const branch = git.run(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(worktreepath)%09%(symref)", ref]);
  return !branch.code && !branch.stderr && branch.stdout === ref + "\t" + candidate.head + "\t\t\n";
}

export function pruneGuard(projectDir: string, deps: Asked, codex?: CodexSessions) {
  const git = gitAt(projectDir, deps.runner);
  return (candidate: PruneCandidate, action: "remove" | "delete-branch"): string | undefined => {
    try {
      const sessions = pruneSessions(deps, codex);
      if (!sessions.ok) return `prune stopped: sessions can't be read (${sessions.reason})`;
      const busy = treeOccupant(candidate.path, { sessions, claims: [], worktreePaths: [candidate.path] });
      if (busy) return "prune stopped: " + busy;
      const common = gitCommonDir(git);
      if (!common.ok) return "prune stopped: " + common.reason;
      const workers = workersOf(common.value);
      if (!workers.ok) return "prune stopped: " + workers.reason;
      const there = workers.value.find((worker) => (occupies(worker) || worker.astray)
        && (worker.cwd === candidate.path || (candidate.branch !== undefined && worker.branch === candidate.branch)));
      if (there) return "prune stopped: the worker on " + nameOf(there) + " has it";
      const refusal = writeRefusal(projectDir, deps.runner, (claim) =>
        canonicalPath(claim.workspace) === candidate.path || (!!candidate.branch && claim.branch === candidate.branch));
      if (refusal) return "writer protection: " + refusal;
      if (action === "remove") {
        if (!unchangedTree(git, candidate)) return "prune stopped: worktree changed or could not be verified";
      } else if (!unchangedBranch(git, candidate)) return "prune stopped: branch changed or could not be verified";
    } catch {
      return "prune stopped: could not verify current occupancy";
    }
  };
}
