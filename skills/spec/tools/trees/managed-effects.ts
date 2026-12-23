import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { checkoutPaths, gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { Workspace } from "../workspaces/list";

const IN_PROGRESS = ["rebase-apply", "rebase-merge", "BISECT_START", "BISECT_LOG", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"];

export function stableCheckout(tree: Workspace, common: string, runner: Runner): boolean {
  const git = gitAt(tree.path, runner);
  const dir = git.out(["rev-parse", "--absolute-git-dir"]);
  const paths = checkoutPaths(git);
  return !tree.detached && dir.ok && paths?.top === tree.path && realpathSync(paths.common) === common
    && !IN_PROGRESS.some((name) => lstatSync(join(dir.value, name), { throwIfNoEntry: false }));
}

