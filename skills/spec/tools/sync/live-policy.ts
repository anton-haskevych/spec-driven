import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";

interface Main { name: string; tip: string }

export function stillPublished(git: Git, main: Main): boolean {
  const listed = networkGit(git).out(["ls-remote", "--symref", "origin", "HEAD"], NETWORK);
  return listed.ok && listed.value === `ref: refs/heads/${main.name}\tHEAD\n${main.tip}\tHEAD`;
}
