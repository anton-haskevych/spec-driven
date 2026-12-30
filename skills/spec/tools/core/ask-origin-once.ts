import type { Runner, RunResult } from "./run";

const ASKED = "git remote get-url origin";
// Git says so when there is no origin. Any other failure can pass.
const NO_SUCH_REMOTE = 2;

// For one command (dispatch.ts). Whatever opens the hub or reads the settings asks Git which project this is, and that doesn't
// change meanwhile. Not for a process that lives on.
export function askOriginOnce(runner: Runner): Runner {
  const known = new Map<string | undefined, RunResult>();
  return { run(argv, options = {}) {
    if (argv.join(" ") !== ASKED) return runner.run(argv, options);
    const answer = known.get(options.cwd) ?? runner.run(argv, options);
    if (answer.code === 0 || answer.code === NO_SUCH_REMOTE) known.set(options.cwd, answer);
    return answer;
  } };
}
