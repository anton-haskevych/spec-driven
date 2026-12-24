import { gitAt } from "../core/git";
import { ranOutOfTime, type Runner, type RunResult } from "../core/run";
import { canonicalPath, loadWorkspaces } from "./list";
import { onlyCopiesIn } from "./only-copies";
import { programsIn } from "./programs-in";
import type { Stays } from "./stays";

// The one rule for everybody who removes a folder: only when nothing in it would be lost and no program uses it.

// `clone`: any folder of the same clone. Undefined: it can go.
export function whyFolderStays(clone: string, path: string, runner: Runner): Stays | undefined {
  const git = gitAt(clone, runner), folder = canonicalPath(path);
  const trees = loadWorkspaces(git), main = trees.ok ? trees.value.find(({ isMain }) => isMain) : undefined;
  if (!main) return { why: "unread", names: [trees.ok ? "the main folder can't be found" : trees.reason] };
  const copies = onlyCopiesIn(git, folder, main.path);
  if (!copies.ok) return { why: "unread", names: [copies.reason] };
  if (copies.value.length) return { why: "only-copies", names: copies.value };
  const programs = programsIn(folder, runner);
  if (!programs.ok) return { why: "unread", names: [programs.reason] };
  return programs.value.length ? { why: "in-use", names: programs.value } : undefined;
}

// Deleting a big folder takes a while, and a removal stopped halfway leaves one that reads as edited.
const REMOVE_MS = 5 * 60_000;

// Git looks once more, whatever the person's settings say about files it has never seen.
export function removeFolder(clone: string, path: string, runner: Runner): RunResult & { isLate: boolean } {
  const removed = gitAt(clone, runner).run(["-c", "status.showUntrackedFiles=normal", "worktree", "remove", path], { timeoutMs: REMOVE_MS });
  return { ...removed, isLate: ranOutOfTime(removed) };
}
