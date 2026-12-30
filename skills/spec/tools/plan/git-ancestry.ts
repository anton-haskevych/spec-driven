import type { Git } from "../core/git";
import type { IsAncestor } from "./pr-sync";

export function gitAncestry(git: Git): IsAncestor {
  return (sha, of) => git.run(["merge-base", "--is-ancestor", sha, of]).code === 0;
}
