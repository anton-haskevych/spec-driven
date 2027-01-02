import { claimsHere } from "../claims/on-this-computer";
import { fetchClaims } from "../claims/remote";
import { bringCommit } from "../core/bring-commit";
import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { locateSpecFile } from "../core/spec-folders";
import { allTreeChanges } from "./tidy-holders";

// The claims that the hub knows, of every computer.
export type HeardClaims = Result<readonly { spec: string }[]>;

export async function heldPlans(git: Git, runner: AsyncRunner, main: string): Promise<Result<Map<string, string>>> {
  const trees = await allTreeChanges(git, runner, main);
  if (!trees.ok) return trees;
  const held = new Map<string, string>();
  for (const tree of trees.value) for (const spec of tree.specs) held.set(spec, "worktree changes");
  const pushed = pushedChanges(git, main);
  if (!pushed.ok) return pushed;
  for (const spec of pushed.value) held.set(spec, "pushed branch changes");
  const here = claimsHere(git);
  if (!here.ok) return here;
  const remote = fetchClaims(git);
  if (!remote.ok) return remote;
  for (const claim of [...here.value, ...remote.value.map(row => row.claim)]) held.set(claim.spec, "claimed");
  return { ok: true, value: held };
}

// What `heldPlans` found before a write, and who claimed something since.
export function withNewClaims(held: Result<Map<string, string>>, claims: HeardClaims): Result<Map<string, string>> {
  if (!held.ok) return held;
  if (!claims.ok) return claims;
  return { ok: true, value: new Map([...held.value, ...claims.value.map(({ spec }) => [spec, "claimed"] as const)]) };
}

function pushedChanges(git: Git, main: string): Result<Set<string>> {
  const listed = networkGit(git).out(["ls-remote", "--heads", "origin"], NETWORK);
  if (!listed.ok) return listed;
  const heads = new Set(listed.value.split("\n").filter(Boolean).map(row => row.split("\t")[0]!));
  const changed = new Set<string>();
  for (const head of heads) {
    if (head === main) continue;
    if (!fullCommit(head) || !bringCommit(git, head)) return { ok: false, reason: "unreadable pushed branch" };
    const diff = git.out(["diff", "--name-only", "-z", "--no-renames", main + "..." + head,
      "--", ":(top)docs/specs", ":(top,glob)*/docs/specs/**"]);
    if (!diff.ok) return diff;
    for (const path of diff.value.split("\0")) {
      const located = locateSpecFile("/" + path);
      if (located) changed.add(located.spec.name);
    }
  }
  return { ok: true, value: changed };
}
