import type { Git } from "../core/git";
import { gitFailureReason } from "../core/git";
import { NETWORK, NOTHING_ELSE, pushDeclined, pushOutcome } from "../core/remote-push";
import type { PushGate } from "./push";

export type CommitPush = { kind: "pushed" } | { kind: "offline" | "waits"; reason: string }
  // `isBehind`: the branch on the remote has commits that this one lacks.
  | { kind: "gone"; reason: string; isBehind?: true };

// Sends the commit a session ticked a task with. The branch can have gone on since: with the commit, then nothing is left
// to do, or without it, then the session has to look at its work again.
export function pushCommit(git: Git, sha: string, branch: string, gate: PushGate): CommitPush {
  const name = sha.slice(0, 7), ref = `refs/heads/${branch}`;
  const hold = gate(branch, sha);
  if (hold) {
    const looks = [branch, ...(hold.movedTo === undefined ? [] : [hold.movedTo])].map((each) => lookFor(git, sha, each));
    if (looks.some(({ found }) => found)) return { kind: "pushed" };
    const silent = looks.find(({ problem }) => problem !== undefined);
    if (silent) return { kind: "offline", reason: silent.problem ?? "" };
    return { kind: hold.movedTo ? "gone" : "waits", reason: `${name}: ${hold.reason}` };
  }
  const isHere = (ancestor: string, tip: string) => git.run(["merge-base", "--is-ancestor", ancestor, tip]).code === 0;
  const stillOn = () => {
    const { found, problem } = lookFor(git, sha, branch);
    if (problem !== undefined) return { kind: "offline", reason: problem } as const;
    return found ? { kind: "pushed" } as const : { kind: "gone", reason: `${name} is no longer on ${branch}` } as const;
  };
  if (git.run(["cat-file", "-e", `${sha}^{commit}`]).code !== 0) return { kind: "gone", reason: `${name} is no longer in this clone` };
  const branchIsHere = git.run(["rev-parse", "--verify", "-q", ref]).code === 0;
  if (branchIsHere && !isHere(sha, ref)) return stillOn();
  if (isHere(sha, `refs/remotes/origin/${branch}`)) return { kind: "pushed" };
  const result = git.run(["push", "--porcelain", "--no-verify", ...NOTHING_ELSE, "origin", `${sha}:${ref}`], NETWORK);
  if (result.code === 0) return { kind: "pushed" };
  const rule = pushDeclined(result, ref);
  if (rule !== undefined) return { kind: "gone", reason: `the remote turned ${name} down (${rule})` };
  if (pushOutcome(result, ref).kind === "offline") return { kind: "offline", reason: gitFailureReason(result.stderr) || `exit ${result.code}` };
  const now = stillOn();
  return now.kind === "gone" ? { ...now, isBehind: true } : now;
}

const NO_REMOTE_REF = /couldn't find remote ref/i;

function lookFor(git: Git, sha: string, branch: string): { found: boolean; problem?: string } {
  const fetched = git.run(["fetch", "-q", "--no-tags", "origin", `refs/heads/${branch}`], NETWORK);
  if (fetched.code === 0) return { found: git.run(["merge-base", "--is-ancestor", sha, "FETCH_HEAD"]).code === 0 };
  return NO_REMOTE_REF.test(fetched.stderr) ? { found: false } : { found: false, problem: gitFailureReason(fetched.stderr) || `exit ${fetched.code}` };
}
