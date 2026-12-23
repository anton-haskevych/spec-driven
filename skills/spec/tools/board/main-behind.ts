import type { Git } from "../core/git";
import { mainFolderText } from "../sync/rules";
import { stillInTheWay, type HeldBack } from "../sync/main-folder";
import type { Workspace } from "../workspaces/list";
import type { AttentionRow } from "./model";

export type MainBehind = Omit<Extract<AttentionRow, { kind: "main-behind" }>, "kind">;

// Why the main folder didn't follow main, while that is still so. Commits in the way are a row of their own (`main-ahead`).
export function mainBehind(git: Git, held: HeldBack | undefined, trees: readonly Workspace[], branch: string): MainBehind | undefined {
  const folder = held && trees.find((tree) => tree.branch === branch && !tree.prunable);
  if (!folder || held.inTheWay.kind !== "edits" || !stillInTheWay(git, folder, held)) return undefined;
  return { branch, commits: held.behind, paths: held.inTheWay.paths };
}

export const mainBehindText = ({ commits, paths }: MainBehind) => mainFolderText(commits, { kind: "edits", paths });
