import { gitFailureReason, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK, NOTHING_ELSE } from "../core/remote-push";
import type { Result } from "../core/result";

// Commits whose branch is closed for a release. Each is on the remote under a ref of its own, and this clone has the same
// ref to know it by.
const FOLDER = "refs/spec-held";

// For `git rev-list --not`: these are safe on the remote.
export const HELD_COMMITS = `--glob=${FOLDER}`;

export function keepHeldCommit(git: Git, spec: string, sha: string): Result<void> {
  const ref = `${FOLDER}/${spec}/${sha}`;
  if (git.run(["rev-parse", "--verify", "-q", ref]).code === 0) return { ok: true, value: undefined };
  const pushed = networkGit(git).run(["push", "--porcelain", "--no-verify", ...NOTHING_ELSE, "origin", `${sha}:${ref}`], NETWORK);
  if (pushed.code !== 0) return { ok: false, reason: gitFailureReason(pushed.stderr) || `exit ${pushed.code}` };
  const known = git.out(["update-ref", ref, sha]);
  return known.ok ? { ok: true, value: undefined } : known;
}

// Once `sha` is on a branch, so is everything it holds. A commit that was given back is brought there by its session.
export function letGoOfHeldCommits(git: Git, spec: string, sha: string): void {
  const held = git.out(["for-each-ref", "--format=%(refname)", `--merged=${sha}`, `${FOLDER}/${spec}/`]);
  const refs = held.ok ? held.value.split("\n").filter(Boolean) : [];
  if (!refs.length || networkGit(git).run(["push", "--porcelain", "--no-verify", "origin", ...refs.map((ref) => `:${ref}`)], NETWORK).code !== 0) return;
  for (const ref of refs) git.run(["update-ref", "-d", ref]);
}
