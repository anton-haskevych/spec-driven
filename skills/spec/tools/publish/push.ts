import { projectChanged } from "../core/command-change";
import type { Git } from "../core/git";
import { gitFailureReason } from "../core/git";
import { previewPaths } from "../core/preview-paths";
import { NETWORK, NOTHING_ELSE, PUSH_WITH_HOOKS, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import type { RunOptions, RunResult } from "../core/run";
import { isSpecDocPath } from "../core/spec-folders";

export interface Pushed {
  branch: string;
  commits: number;
  behind: number;
}

// `refused`: this tool wouldn't push (detached HEAD, code on the default branch); `rejected`: origin said no.
export type BranchPush =
  | ({ kind: "pushed" } & Pushed)
  | { kind: "offline"; branch: string; reason: string }
  | { kind: "rejected"; branch: string; reason: string }
  // `hold`: the gate said no.
  | { kind: "refused"; reason: string; hold?: PushHold };

// Why a branch may not move now. `unread`: nobody could tell, so it counts as offline. `movedTo`: the branch that took over.
export interface PushHold {
  reason: string;
  unread?: true;
  movedTo?: string;
  // The session has its phase no more, so nothing of it leaves, documents included.
  lost?: true;
  // One of the commits is the reason, so only whoever made it can change that.
  inCommits?: true;
}

// `leaving`: the commit that is about to go there. Undefined: nothing new leaves, or its content is on origin already.
export type PushGate = (branch: string, leaving: string | undefined) => PushHold | undefined;

export interface PushOptions {
  // Required: a push that forgot to ask could restart the checks of a PR in review.
  gate: PushGate;
  network?: Omit<RunOptions, "cwd">;
  verify?: boolean;
  beforePush?: () => string | undefined;
  // Exactly this one, however far the session is by then, and nothing beside it. Absent: what is checked out.
  commit?: string;
}

// A save while working: never waits on a credential prompt or a slow origin, never runs pre-push hooks.
export const SAVE: Omit<PushOptions, "gate"> = { network: NETWORK, verify: false };

const STOPPED_LOCALLY = /failed to push some refs/;
const FATAL = /^fatal:/m;

export function pathsOutsideSpecDocs(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => path && !isSpecDocPath(path)))];
}

// `base` is the branch this one was cut from (a lane's is feat/<spec>): new commits and "behind" count against it.
// The code-on-the-default-branch guard always reads `defaultBranch`.
export interface PushBases {
  defaultBranch: string;
  base?: string;
}

// An explicit refspec: a bare `git push` from a worktree branch created off origin/main pushes to main.
export function pushBranch(git: Git, { defaultBranch, base = defaultBranch }: PushBases, options: PushOptions): BranchPush {
  const branch = checkedOut(git);
  if (!branch.ok) return { kind: "refused", reason: branch.reason };
  git.run(["fetch", "-q", "origin", base], options.network ?? NETWORK);

  const remoteBase = `refs/remotes/origin/${base}`;
  const unpushed = unpushedRange(git, branch.value, base);
  const onDefault = branch.value === defaultBranch ? codeOnDefaultBranch(git, defaultBranch, unpushed) : undefined;
  if (onDefault) return { kind: "refused", reason: onDefault };

  const counted = countCommits(git, ["--first-parent", unpushed]);
  if (!counted.ok) return { kind: "refused", reason: counted.reason };
  const commits = counted.value;
  const upstream = git.out(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const setUpstream = !upstream.ok || upstream.value !== `origin/${branch.value}`;
  const flags = [...(setUpstream ? ["-u"] : []), ...(options.verify === false ? ["--no-verify"] : []), ...(options.commit ? NOTHING_ELSE : [])];
  const ref = `refs/heads/${branch.value}`;
  const refusal = options.beforePush?.();
  if (refusal) return { kind: "refused", reason: refusal };
  // What was checked is what is pushed, whatever is committed here meanwhile.
  const head = options.commit === undefined ? git.out(["rev-parse", "HEAD"]) : { ok: true as const, value: options.commit };
  if (!head.ok) return { kind: "refused", reason: head.reason };
  const hold = options.gate(branch.value, head.value);
  if (hold) return hold.unread ? { kind: "offline", branch: branch.value, reason: hold.reason } : { kind: "refused", reason: hold.reason, hold };
  const result = git.run(["push", "--porcelain", ...flags, "origin", `${head.value}:${ref}`], options.network ?? PUSH_WITH_HOOKS);
  // Git only sets it for a branch that is pushed by its name.
  if (result.code === 0 && setUpstream) git.run(["branch", "-q", `--set-upstream-to=origin/${branch.value}`]);
  if (result.code === 0 && commits) projectChanged();
  if (result.code === 0) {
    const behind = countCommits(git, [`HEAD..${remoteBase}`]);
    return behind.ok ? { kind: "pushed", branch: branch.value, commits, behind: behind.value }
      : { kind: "offline", branch: branch.value, reason: behind.reason };
  }
  const reason = `git push failed: ${gitFailureReason(result.stderr) || `exit ${result.code}`}`;
  return { kind: answeredNo(result, ref) ? "rejected" : "offline", branch: branch.value, reason };
}

function checkedOut(git: Git): Result<string> {
  const branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  return branch.ok && branch.value ? branch : { ok: false, reason: "detached HEAD — check out a branch before pushing" };
}

function unpushedRange(git: Git, branch: string, base: string): string {
  const remoteBranch = `refs/remotes/origin/${branch}`;
  const pushedBefore = git.run(["rev-parse", "--verify", "-q", remoteBranch]).code === 0;
  return `${pushedBefore ? remoteBranch : `refs/remotes/origin/${base}`}..HEAD`;
}

// For a commit that somebody else pushes later: the branch it goes to. No network.
export function branchToPush(git: Git, defaultBranch: string): Result<string> {
  const branch = checkedOut(git);
  const refusal = branch.ok && branch.value === defaultBranch ? codeOnDefaultBranch(git, defaultBranch, unpushedRange(git, defaultBranch, defaultBranch)) : undefined;
  return refusal ? { ok: false, reason: refusal } : branch;
}

// For callers that report any failure the same way (`spec.ts push`, publish-docs, pr open).
export function pushResult(push: BranchPush): Result<Pushed> {
  if (push.kind !== "pushed") return { ok: false, reason: push.reason };
  return { ok: true, value: { branch: push.branch, commits: push.commits, behind: push.behind } };
}

// A ref origin answered for, or a push stopped before it left (a pre-push hook): git says "failed to push"
// with no fatal error. Anything else never reached origin.
function answeredNo(result: RunResult, ref: string): boolean {
  if (pushOutcome(result, ref).kind !== "offline") return true;
  return STOPPED_LOCALLY.test(result.stderr) && !FATAL.test(result.stderr);
}

export function codeOnDefaultBranch(git: Git, defaultBranch: string, unpushed: string): string | undefined {
  const log = git.run(["log", "--name-only", "--no-renames", "-z", "--format=", unpushed]);
  if (log.code !== 0) return `can't read ${defaultBranch}'s unpushed commits (${gitFailureReason(log.stderr) || `exit ${log.code}`}) — not pushing to ${defaultBranch}`;
  const outside = pathsOutsideSpecDocs(log.stdout.split("\0").map((path) => path.trim()));
  if (outside.length === 0) return undefined;
  return `${defaultBranch} has unpushed changes outside docs/specs (${previewPaths(outside)}) — not pushing code to ${defaultBranch}; ask the user`;
}

export function countCommits(git: Git, range: readonly string[]): Result<number> {
  const counted = git.out(["rev-list", "--count", ...range]);
  if (!counted.ok) return counted;
  const value = Number(counted.value);
  return /^\d+$/.test(counted.value) && Number.isSafeInteger(value) ? { ok: true, value } : { ok: false, reason: "cannot count commits" };
}
