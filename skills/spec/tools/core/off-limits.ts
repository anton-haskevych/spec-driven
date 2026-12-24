import { runsFromSource } from "./from-source";
import { gitCommand } from "./git-process";
import type { RunOptions, Runner, RunResult } from "./run";

// In a project that people work with, source code pushes nothing, removes no folder and moves no old files, whatever hub it
// was pointed at. An empty hub knows none of the workers and claims that protect a folder.

const ON_THIS_COMPUTER = /^([/.~]|file:)/;

// One whose remotes are all folders on this computer is a throwaway project, like those of the tests.
export function isOffLimits(project: string | undefined, runner: Runner, { git = "git", env }: Pick<RunOptions, "env"> & { git?: string } = {}): boolean {
  if (!runsFromSource()) return false;
  const remotes = runner.run([git, "remote", "-v"], { cwd: project, env });
  return remotes.stdout.split("\n").some((line) => /\t/.test(line) && !ON_THIS_COMPUTER.test(line.split("\t")[1]!));
}

export const HANDS_OFF = "these tools run from a source checkout, so they push nothing and remove no folder in a real project. The installed plugin does";

// The answer to a command that such code may not run. Undefined: it may.
export function refusedFromSource(argv: readonly string[], { cwd, env }: RunOptions, runner: Runner): RunResult | undefined {
  const [command, action] = gitCommand(argv);
  if (command !== "push" && !(command === "worktree" && action === "remove")) return undefined;
  if (!isOffLimits(cwd, runner, { git: argv[0], env })) return undefined;
  // Git's own words for a push that never left. Otherwise its caller would ask to run it again.
  return { code: 1, stdout: "", stderr: `error: ${HANDS_OFF}\n${command === "push" ? "error: failed to push some refs\n" : ""}` };
}
