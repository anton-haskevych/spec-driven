import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { uncommitted } from "../workspaces/changes";

// For whoever gives a folder away or moves it. One that can't be read has edits.
export function hasUncommittedChanges(tree: string, runner: Runner): boolean {
  const edits = uncommitted(gitAt(tree, runner));
  return !edits.ok || edits.value.paths.length > 0;
}
