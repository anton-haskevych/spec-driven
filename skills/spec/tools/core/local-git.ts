import { gitAt } from "./git";
import type { Result } from "./result";
import type { AsyncRunner, Runner, RunOptions, RunResult } from "./run";

// What Git answers and does in this clone alone. The lint rule in lint/one-way-out.ts takes any other word for a way out.
export const LOCAL_VERBS = ["add", "branch", "cat-file", "check-attr", "check-ignore", "check-ref-format", "commit-tree", "config", "diff",
  "diff-tree", "for-each-ref", "hash-object", "log", "ls-files", "ls-tree", "merge", "merge-base", "merge-tree", "mktree", "read-tree",
  "reflog", "remote", "reset", "rev-list", "rev-parse", "show", "show-ref", "status", "symbolic-ref", "update-index", "update-ref", "var",
  "worktree", "write-tree"] as const;
export type LocalVerb = (typeof LOCAL_VERBS)[number];

// `git`: Git's own options, which stand before the verb.
type LocalOptions = Omit<RunOptions, "cwd"> & { git?: readonly string[] };

export interface LocalGit {
  run(verb: LocalVerb, words?: readonly string[], options?: LocalOptions): RunResult;
  out(verb: LocalVerb, words?: readonly string[], options?: LocalOptions): Result<string>;
}

export function localGitAt(cwd: string, runner: Runner): LocalGit {
  const git = gitAt(cwd, localGit(runner));
  return {
    run: (verb, words = [], { git: before = [], ...options } = {}) => git.run([...before, verb, ...words], options),
    out: (verb, words = [], { git: before = [], ...options } = {}) => git.out([...before, verb, ...words], options),
  };
}

function localOptions(options?: RunOptions): RunOptions {
  return { ...options, env: { ...options?.env,
    GIT_OPTIONAL_LOCKS: "0", GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1",
  } };
}

const GIT_ONLY: RunResult = { code: 1, stdout: "", stderr: "local reads use Git only" };

// A missing default ref can otherwise trigger GitHub discovery during inference.
export function localGit(runner: Runner): Runner {
  return { run: (args, options) => args[0] === "git" ? runner.run(args, localOptions(options)) : GIT_ONLY };
}

export function localGitReaders<T extends { runner: Runner; asyncRunner: AsyncRunner }>(deps: T) {
  const asyncRunner: AsyncRunner = { run: async (args, options) => args[0] === "git" ? deps.asyncRunner.run(args, localOptions(options)) : GIT_ONLY };
  return { ...deps, runner: localGit(deps.runner), asyncRunner };
}
