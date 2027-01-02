import type { Git } from "./git";
import type { Result } from "./result";
import { endedEarly, type RunResult } from "./run";

// A partial clone would otherwise fetch the commit to answer.
const looksFor = (git: Git, sha: string) => git.run(["cat-file", "-e", `${sha}^{commit}`], { env: { GIT_NO_LAZY_FETCH: "1" } });

// A failed command also answers "no" here.
export const hasCommit = (git: Git, sha: string): boolean => looksFor(git, sha).code === 0;

// For whoever concludes something from a commit that isn't here. The result of a Git that didn't get to an answer.
export function lacksCommit(git: Git, sha: string): boolean | RunResult {
  const result = looksFor(git, sha);
  return endedEarly(result) ? result : result.code !== 0;
}

// Where this clone last saw a branch of origin.
export function originTip(git: Git, branch: string): Result<string> {
  return git.out(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}^{commit}`]);
}
