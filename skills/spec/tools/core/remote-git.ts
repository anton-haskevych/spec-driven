import { gitFailureReason, type Git } from "./git";
import type { Result } from "./result";
import type { RunOptions, RunResult } from "./run";

// Exactly these commits, and no ref or other history moves with them.
export const FETCH_COMMITS = ["fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags",
  "--no-recurse-submodules", "--no-auto-maintenance"] as const;

// Every call to the remote says how long it may take.
export type RemoteLimit = Omit<RunOptions, "cwd"> & { timeoutMs: number };

export interface LeasedPush {
  // What each ref has to be on the remote. "": it isn't there yet.
  leases: readonly (readonly [ref: string, expected: string])[];
  // A URL instead of origin.
  destination?: string;
}

// The way to origin. Only the sync, publishing and what has to stay live get one.
export interface RemoteGit {
  // Skips the project's hooks: some run its test suite.
  push(refspecs: readonly string[], options: LeasedPush, limit: RemoteLimit): RunResult;
  fetch(commits: readonly string[], limit: RemoteLimit): RunResult;
  // Refs or patterns, each found one with its commit.
  listRefs(refs: readonly string[], limit: RemoteLimit): Result<ReadonlyMap<string, string>>;
}

// The same Git with every word allowed. For the adapters, and for a live question that RemoteGit has no action for.
export interface NetworkGit {
  run(args: readonly string[], options: Omit<RunOptions, "cwd">): RunResult;
  out(args: readonly string[], options: Omit<RunOptions, "cwd">): Result<string>;
}

// A Git takes any words when it runs. Only its type says which. The lint rule counts who asks for this.
export const networkGit = (git: Git): NetworkGit => git;

export function remoteGit(local: Git): RemoteGit {
  const git = networkGit(local);
  return {
    push: (refspecs, { leases, destination }, limit) => git.run(["push", "--porcelain", "--no-verify",
      ...leases.map(([ref, expected]) => `--force-with-lease=${ref}:${expected}`), ...(destination ? ["--", destination] : ["origin"]), ...refspecs], limit),
    fetch: (commits, limit) => git.run([...FETCH_COMMITS, "origin", ...commits], limit),
    listRefs(refs, limit) {
      const { code, stdout, stderr } = git.run(["ls-remote", "--refs", "origin", ...refs], limit);
      if (code !== 0) return { ok: false, reason: `git ls-remote failed: ${gitFailureReason(stderr) || `exit ${code}`}` };
      return { ok: true, value: new Map(stdout.split("\n").filter(Boolean).map((row) => {
        const [sha = "", ref = ""] = row.split("\t");
        return [ref, sha];
      })) };
    },
  };
}
