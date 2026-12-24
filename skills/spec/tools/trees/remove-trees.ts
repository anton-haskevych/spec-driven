import { gitAt, gitFailureReason } from "../core/git";
import type { Result } from "../core/result";
import { ranOutOfTime, type Runner } from "../core/run";
import { staysBecause, type Stays } from "../workspaces/stays";
import { removeFolder, whyFolderStays } from "../workspaces/why-folder-stays";
import type { PruneCandidate } from "./prune-rules";

export interface PruneOutcome {
  path: string;
  branch?: string;
  // Why the tree is still there; unset when it was removed.
  kept?: string;
  // What is in it, when that is why.
  stays?: Stays;
  // Nobody looked now.
  isKnown?: true;
  // Why its branch is still there after the tree went.
  branchKept?: string;
  protected?: boolean;
  // Somebody was given the folder a moment ago.
  isGiven?: true;
}

export interface Removing {
  // The last look at who is there, right before each change.
  beforeChange(candidate: PruneCandidate, action: "remove" | "delete-branch"): string | undefined;
  turnOn(path: string): Result<(() => void) | undefined>;
  // What somebody found in it a short while ago. A look takes seconds in a big project.
  known?(candidate: PruneCandidate): Stays | undefined;
}

const BRANCH_MS = 10_000;

export function applyPrune(projectDir: string, runner: Runner, candidates: readonly PruneCandidate[], { beforeChange, turnOn, known }: Removing): PruneOutcome[] {
  let refusal: string | undefined;
  return candidates.map((candidate) => {
    const { path, branch } = candidate, named = { path, ...(branch && { branch }) };
    const already = known?.(candidate);
    if (already) return { ...named, kept: staysBecause(already), stays: already, isKnown: true };
    const turn = refusal ? undefined : turnOn(path);
    if (turn && !turn.ok) refusal = "prune stopped: " + turn.reason;
    if (turn?.ok && !turn.value) return { ...named, kept: "somebody was just given it", isGiven: true };
    try { return { ...named, ...remove(candidate) }; } finally { if (turn?.ok) turn.value?.(); }
  });

  function remove(candidate: PruneCandidate): Omit<PruneOutcome, "path" | "branch"> {
    const { path, branch, head } = candidate;
    // One that takes too long keeps itself only, not those behind it.
    const stays = refusal ? undefined : whyFolderStays(projectDir, path, runner);
    if (stays) return { kept: staysBecause(stays), stays };
    refusal ??= beforeChange(candidate, "remove");
    if (refusal) return { kept: refusal, protected: true };
    const removed = removeFolder(projectDir, path, runner);
    if (removed.isLate) return { kept: refusal = `prune stopped: Git did not finish removing ${path}`, protected: true };
    if (removed.code !== 0) return { kept: "git worktree failed: " + (gitFailureReason(removed.stderr) || "exit " + removed.code) };
    if (!branch) return {};
    refusal = beforeChange(candidate, "delete-branch");
    if (refusal) return { branchKept: refusal, protected: true };
    // A push or a commit can advance the branch after the guard read it.
    const deleted = gitAt(projectDir, runner).run(["update-ref", "--no-deref", "-d", "refs/heads/" + branch, head], { timeoutMs: BRANCH_MS });
    if (ranOutOfTime(deleted)) return { branchKept: refusal = `prune stopped: Git did not finish deleting branch ${branch}`, protected: true };
    return deleted.code === 0 ? {} : { branchKept: "git update-ref failed: " + (gitFailureReason(deleted.stderr) || "exit " + deleted.code) };
  }
}
