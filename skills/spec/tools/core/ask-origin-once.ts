import type { Runner, RunResult } from "./run";

const ASKED = "git remote get-url origin";

// For one command that opens the hub many times. Each time it asks Git which project this is, and that doesn't change
// meanwhile.
export function askOriginOnce(runner: Runner): Runner {
  const known = new Map<string | undefined, RunResult>();
  return { run(argv, options = {}) {
    if (argv.join(" ") !== ASKED) return runner.run(argv, options);
    const answer = known.get(options.cwd) ?? runner.run(argv, options);
    if (answer.code === 0) known.set(options.cwd, answer);
    return answer;
  } };
}
