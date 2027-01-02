import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";

interface Main { name: string; tip: string }

export function stillPublished(git: Git, main: Main): boolean {
  const listed = networkGit(git).out(["ls-remote", "--symref", "origin", "HEAD"], NETWORK);
  return listed.ok && listed.value === `ref: refs/heads/${main.name}\tHEAD\n${main.tip}\tHEAD`;
}

export function changedPaths(git: Git, sha: string): string[] | undefined {
  if (!fullCommit(sha)) return;
  const result = git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "-z", sha + "^1", sha, "--"]);
  const paths = result.stdout.split("\0");
  if (result.code || result.stderr || paths.pop() !== "" || paths.some(path => !path || path.includes("\ufffd"))) return;
  return paths;
}
