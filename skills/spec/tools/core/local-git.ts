import type { AsyncRunner, Runner, RunOptions, RunResult } from "./run";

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
