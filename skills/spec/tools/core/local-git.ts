import type { AsyncRunner, Runner, RunOptions } from "./run";

function localOptions(options?: RunOptions): RunOptions {
  return { ...options, env: { ...options?.env,
    GIT_OPTIONAL_LOCKS: "0", GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1",
  } };
}

// A missing default ref can otherwise trigger GitHub discovery during inference.
export function localGit(runner: Runner): Runner {
  return { run: (args, options) => args[0] === "git" ? runner.run(args, localOptions(options))
    : { code: 1, stdout: "", stderr: "local reads use Git only" } };
}

export function localGitReaders<T extends { runner: Runner; asyncRunner: AsyncRunner }>(deps: T) {
  const asyncRunner: AsyncRunner = { run: (args, options) => deps.asyncRunner.run(args, localOptions(options)) };
  return { ...deps, runner: localGit(deps.runner), asyncRunner };
}
