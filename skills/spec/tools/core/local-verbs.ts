// What Git answers and does in this clone alone. The lint rule in lint/one-way-out.ts takes any other word for a way out.
export const LOCAL_VERBS = ["add", "branch", "cat-file", "check-attr", "check-ignore", "check-ref-format", "commit-tree", "config", "diff",
  "diff-tree", "for-each-ref", "hash-object", "log", "ls-files", "ls-tree", "merge", "merge-base", "merge-tree", "mktree", "read-tree",
  "reflog", "remote", "reset", "rev-list", "rev-parse", "show", "show-ref", "status", "symbolic-ref", "update-index", "update-ref", "var",
  "worktree", "write-tree"] as const;
export type LocalVerb = (typeof LOCAL_VERBS)[number];
