import { readClaimDocuments } from "../claims/read-documents";
import { claimOriginKey } from "../claims/managed-store";
import { fullCommit } from "../core/commit";
import { checkoutPaths, stateDirIn, type Git } from "../core/git";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { callerContext } from "../runtime/caller-context";
import { CLAUDE_CODE_SOURCE, ownSessionId } from "../sessions/own";
import { enclosingWriter } from "../workspaces/admission";

export function requireValue<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export function commitAt(git: Git, ref = "HEAD") {
  const sha = requireValue(git.out(["rev-parse", "--verify", ref + "^{commit}"]));
  if (!fullCommit(sha)) throw Error("cannot verify commit");
  return sha;
}

function branchHere(git: Git) {
  const ref = git.out(["symbolic-ref", "-q", "--no-recurse", "HEAD"]);
  if (!ref.ok || !ref.value.startsWith("refs/heads/")) throw Error("detached HEAD — check out a branch before pushing");
  return ref.value.slice("refs/heads/".length);
}

export function publicationScope(git: Git, main: string, command: string, spec?: string) {
  const paths = checkoutPaths(git);
  const branch = branchHere(git);
  const origin = requireValue(claimOriginKey(git));
  if (!paths || !origin) throw Error("cannot verify checkout and origin");
  const caller = callerContext();
  const owner = caller?.own ?? ownSessionId(process.env);
  const claims = requireValue(readClaimDocuments(stateDirIn(paths.common, "claims"), CLAUDE_CODE_SOURCE))
    .filter(({ claim }) => claim.workspace === paths.top || claim.branch === branch).map(({ claim }) => claim);
  const identity = { ...paths, branch, main, origin, command, spec, owner, claims, revision: caller?.revision,
    plan: caller?.planPaths, review: caller?.reviewSpec };
  return { ...paths, branch, main, origin, command, spec, key: Bun.CryptoHasher.hash("sha256", JSON.stringify(identity), "hex") };
}

export type SaveScope = ReturnType<typeof publicationScope>;

export function checkScope(git: Git, scope: SaveScope, head?: string) {
  const writer = enclosingWriter.getStore();
  if (writer && !writer.verify().ok) throw Error("publication writer changed");
  const current = publicationScope(git, scope.main, scope.command, scope.spec);
  if (current.key !== scope.key || (head && commitAt(git) !== head))
    throw Error("publication owner, destination or checkout changed. Preserve the original save.");
}

export function changedPaths(git: Git, from: string, to: string) {
  const diff = git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "-z", from, to]);
  if (diff.code) throw Error("cannot verify changed files");
  return diff.stdout.split("\0").filter(Boolean);
}

export function checkPaths(paths: string[], docsOnly: boolean) {
  const allowed = callerContext()?.planPaths;
  if (allowed && paths.some(path => !allowed.some(root => path.startsWith(root))))
    throw Error("Cannot publish unrelated work with this plan");
  if (docsOnly && paths.some(path => !isSpecDocPath(path))) throw Error("not pushing code to the default branch");
}

export function checkAuthorHistory(git: Git, source: string) {
  if (!callerContext()?.planPaths) return;
  const changes = git.run(["log", "--root", "--name-only", "--no-renames", "--format=", "-z", source, "--not", "--remotes=origin"]);
  if (changes.code) throw Error("Cannot verify work for this plan");
  checkPaths(changes.stdout.split("\0").filter(Boolean), false);
}
