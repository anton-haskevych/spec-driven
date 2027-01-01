import { contains } from "./contains-commit";
import type { Git } from "./git";
import { mergeTree } from "./merge-tree";
import type { Result } from "./result";

// Commits with two parents, built next to the checkout. A fast-forward reaches them, and nothing is changed before that.

const made = (git: Git, tree: string, parents: readonly [string, string], message: string): Result<string> =>
  git.out(["--no-replace-objects", "commit-tree", tree, "-p", parents[0], "-p", parents[1], "-m", message]);

// Exactly the files of `tip`, and the history of both. A squash leaves the commits it shipped outside main. Without this a
// branch that holds some of them would merge main against a base from before the squash: conflicts, or removed code coming
// back in silence.
export function joinHistories(git: Git, tip: string, other: string, message: string): Result<string> {
  return contains(git, tip, other) === true ? { ok: true, value: tip } : made(git, `${tip}^{tree}`, [tip, other], message);
}

export type Merged = { ok: true; value: string } | { ok: false; reason: string; conflicts?: readonly string[] };

// `base` stays the first parent: the commits of whoever works on it are counted along that line.
export function mergeInto(git: Git, base: string, other: string, message: string): Merged {
  const merged = mergeTree(git, base, other);
  if (merged.kind === "failed") return { ok: false, reason: merged.reason };
  if (merged.kind === "conflict") return { ok: false, reason: `both changed ${merged.paths.join(", ")}`, conflicts: merged.paths };
  return made(git, merged.tree, [base, other], message);
}
