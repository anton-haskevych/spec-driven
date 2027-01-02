import { contains } from "../core/contains-commit";
import type { Git } from "../core/git";
import type { IsAncestor } from "./pr-sync";

export function gitAncestry(git: Git): IsAncestor {
  return (sha, of) => contains(git, of, sha) === true;
}
