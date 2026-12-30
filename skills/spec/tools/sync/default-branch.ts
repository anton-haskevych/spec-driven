import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { knownDefaultBranch } from "../mainline/default-branch";

// For whoever goes to the remote anyway. Asks GitHub only before the first round of a clone without origin/HEAD, as Claude's
// cloud makes them. Only its REST API answers there.
export function defaultBranch(cwd: string, runner: Runner): string | undefined {
  const known = knownDefaultBranch(gitAt(cwd, runner));
  if (known) return known;
  const github = runner.run(["gh", "api", "repos/{owner}/{repo}", "--jq", ".default_branch"], { cwd });
  return github.code === 0 && github.stdout.trim() ? github.stdout.trim() : undefined;
}
