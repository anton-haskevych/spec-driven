import { gitFailureReason, type Git } from "./git";
import type { RunResult } from "./run";

export type MergeTree = { kind: "clean"; tree: string } | { kind: "conflict"; tree: string; paths: string[] } | { kind: "failed"; reason: string };

const CONFLICT = 1;

// A conflict's tree holds the conflicted files with their markers.
// A 3-way merge of two commits without touching the checkout. -z: git quotes non-ASCII paths otherwise.
export function mergeTree(git: Git, ours: string, theirs: string): MergeTree {
  return mergeTreeOutcome(git.run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs]));
}

export function mergeTreeOutcome(result: RunResult): MergeTree {
  const [tree = "", ...paths] = result.stdout.split("\0").filter(Boolean);
  if (result.code === 0) return { kind: "clean", tree };
  if (result.code === CONFLICT) return { kind: "conflict", tree, paths };
  return { kind: "failed", reason: `git merge-tree failed (needs git ≥ 2.38): ${gitFailureReason(result.stderr)}` };
}
