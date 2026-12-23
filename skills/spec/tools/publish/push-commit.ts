import type { Git } from "../core/git";
import { gitFailureReason } from "../core/git";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { PushGate } from "./push";

export type CommitPush = { kind: "pushed" } | { kind: "offline"; reason: string } | { kind: "gone"; reason: string } | { kind: "waits"; reason: string };

// Sends one commit a session made offline. A rejection is fine when the branch already holds the commit
// (a later push carried it); otherwise the branch moved on without it.
export function pushCommit(git: Git, sha: string, branch: string, gate: PushGate): CommitPush {
  const hold = gate(branch);
  if (hold) {
    if ([branch, hold.movedTo].some((name) => name !== undefined && onOrigin(git, sha, name))) return { kind: "pushed" };
    return { kind: hold.movedTo ? "gone" : "waits", reason: `${sha.slice(0, 7)}: ${hold.reason}` };
  }
  const ref = `refs/heads/${branch}`;
  const result = git.run(["push", "--porcelain", "--no-verify", "origin", `${sha}:${ref}`], NETWORK);
  if (result.code === 0) return { kind: "pushed" };
  if (pushOutcome(result, ref).kind === "offline") return { kind: "offline", reason: gitFailureReason(result.stderr) || `exit ${result.code}` };
  const fetched = git.run(["fetch", "-q", "--no-tags", "origin", ref], NETWORK);
  if (fetched.code !== 0) return { kind: "offline", reason: gitFailureReason(fetched.stderr) || `exit ${fetched.code}` };
  const contained = git.run(["merge-base", "--is-ancestor", sha, "FETCH_HEAD"]).code === 0;
  return contained ? { kind: "pushed" } : { kind: "gone", reason: `${sha.slice(0, 7)} is no longer on ${branch}` };
}

function onOrigin(git: Git, sha: string, branch: string): boolean {
  return git.run(["fetch", "-q", "--no-tags", "origin", `refs/heads/${branch}`], NETWORK).code === 0
    && git.run(["merge-base", "--is-ancestor", sha, "FETCH_HEAD"]).code === 0;
}
