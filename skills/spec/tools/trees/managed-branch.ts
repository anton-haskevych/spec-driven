import { statSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "../core/git";
import type { Workspace } from "../workspaces/list";
import type { ManagedTarget } from "./managed-state";

const heads = "refs/heads/";

function loose(common: string, ref: string) {
  return statSync(join(common, ref), { bigint: true, throwIfNoEntry: false });
}

export function usesBranch(common: string, branch: string) {
  const target = loose(common, heads + branch);
  return (tree: Workspace): boolean => {
    if (tree.branch === branch) return true;
    if (!tree.branch || !target) return false;
    const other = loose(common, heads + tree.branch);
    return !!other && target.dev === other.dev && target.ino === other.ino;
  };
}

function fold(name: string): string {
  return name.normalize("NFD").toLowerCase().toUpperCase().normalize("NFD");
}

// A commit can shadow a packed sibling, and deleting a packed branch can unlink their shared reflog.
function unambiguous(git: Git, ref: string, existingCommon?: string): boolean {
  const listed = git.run(["for-each-ref", "--format=%(refname)", heads]);
  if (listed.code !== 0 || listed.stderr || !listed.stdout.endsWith("\n") || listed.stdout.includes("\uFFFD")) return false;
  const key = fold(ref);
  const names = listed.stdout.slice(0, -1).split("\n");
  if (existingCommon && !names.includes(ref)) return false;
  return names.every((name) => {
    if (!name.startsWith(heads)) return false;
    if (fold(name) !== key) return true;
    if (!existingCommon) return false;
    if (name === ref) return true;
    const target = loose(existingCommon, ref);
    const other = loose(existingCommon, name);
    return !!target?.isFile() && !!other?.isFile() && (target.dev !== other.dev || target.ino !== other.ino);
  });
}

export function branchAvailable(git: Git, branch: string): boolean {
  const ref = heads + branch;
  const exact = git.run(["show-ref", "--verify", "--quiet", ref]);
  return exact.code === 1 && !exact.stderr && !exact.stdout && unambiguous(git, ref);
}

export function directBranch(git: Git, target: ManagedTarget, common: string): boolean {
  const ref = heads + target.branch;
  if (!unambiguous(git, ref, common)) return false;
  const tip = git.run(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", ref]);
  return tip.code === 0 && !tip.stderr && tip.stdout === ref + "\0" + target.head + "\0\n";
}
