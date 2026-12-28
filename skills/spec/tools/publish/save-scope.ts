import { claimOriginKey } from "../claims/managed-store";
import { fullCommit } from "../core/commit";
import { gitCommonDir, checkoutPaths, type Git } from "../core/git";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { ownSessionId } from "../sessions/own";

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
  // Any session may go on with a save. A resolution is work in a tree of its session.
  const owner = command === "resolve-docs" ? ownSessionId(process.env) : undefined;
  const identity = { ...paths, branch, main, origin, command, spec, owner };
  return { ...paths, branch, main, origin, command, spec, key: Bun.CryptoHasher.hash("sha256", JSON.stringify(identity), "hex") };
}

export type SaveScope = ReturnType<typeof publicationScope>;

export function checkDestination(git: Git, scope: SaveScope) {
  if (requireValue(gitCommonDir(git)) !== scope.common || requireValue(claimOriginKey(git)) !== scope.origin ||
    requireValue(git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])) !== "origin/" + scope.main)
    throw Error("document destination changed");
}

export function checkScope(git: Git, scope: SaveScope, head?: string) {
  const current = publicationScope(git, scope.main, scope.command, scope.spec);
  if (current.key !== scope.key || (head && commitAt(git) !== head))
    throw Error("publication owner, destination or checkout changed. Preserve the original save.");
}

export function changedPaths(git: Git, from: string, to: string) {
  const diff = git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "-z", from, to]);
  if (diff.code) throw Error("cannot verify changed files");
  return diff.stdout.split("\0").filter(Boolean);
}

export function checkOnlyDocs(paths: string[]) {
  if (paths.some(path => !isSpecDocPath(path))) throw Error("not pushing code to the default branch");
}
