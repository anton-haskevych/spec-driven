import type { CannedRuns } from "./stub-runner";

export function fetchMain(sha: string): CannedRuns {
  return [
    [["git", "check-ref-format", "refs/heads/main"], {}],
    [["git", "symbolic-ref", "-q", "--no-recurse", "refs/remotes/origin/main"], { code: 1 }],
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: sha }],
    [["git", "ls-remote", "--refs", "origin", "refs/heads/main"], { stdout: sha + "\trefs/heads/main" }],
    [["git", "fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags",
      "--no-recurse-submodules", "--no-auto-maintenance", "origin", sha], {}],
    [["git", "update-ref", "--no-deref", "refs/remotes/origin/main", sha, sha], {}],
  ];
}
