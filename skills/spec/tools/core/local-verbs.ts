// What Git answers and does in this clone alone. The lint rule in lint/one-way-out.ts takes any other word for a way out.
export const LOCAL_VERBS = ["add", "branch", "cat-file", "check-attr", "check-ignore", "check-ref-format", "checkout", "commit-tree", "config", "diff",
  "diff-tree", "for-each-ref", "hash-object", "log", "ls-files", "ls-tree", "merge", "merge-base", "merge-tree", "mktree", "read-tree",
  "reflog", "remote", "reset", "rev-list", "rev-parse", "show", "show-ref", "status", "symbolic-ref", "update-index", "update-ref", "var",
  "worktree", "write-tree"] as const;
type LocalVerb = (typeof LOCAL_VERBS)[number];

// Most of what `git remote` does asks the remote.
type Local = readonly [Exclude<LocalVerb, "remote">, ...string[]] | readonly ["remote"] | readonly ["remote", "get-url" | "-v", ...string[]];
type Option = "--no-replace-objects" | "--literal-pathspecs" | "--no-optional-locks";
type Setting = "-c" | "-C";
// A command for Git in this clone, with Git's own options in front. The verb has to be written out, so nothing gets past it in a
// variable. It says which words, not that nothing is fetched: a partial clone gets a missing file by itself.
export type LocalWords = Local | readonly [Option, ...Local] | readonly [Option, Option, ...Local] | readonly [Setting, string, ...Local]
  | readonly [Setting, string, Option, ...Local] | readonly [Setting, string, Setting, string, ...Local];
