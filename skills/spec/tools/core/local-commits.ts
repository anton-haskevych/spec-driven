import type { Git } from "./git";
import type { Result } from "./result";

// A partial clone would otherwise fetch the commit to answer.
export function hasCommit(git: Git, sha: string): boolean {
  return git.run(["cat-file", "-e", `${sha}^{commit}`], { env: { GIT_NO_LAZY_FETCH: "1" } }).code === 0;
}

// Where this clone last saw a branch of origin.
export function originTip(git: Git, branch: string): Result<string> {
  return git.out(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}^{commit}`]);
}
