import type { Workspace } from "./list";

export type WorkspaceKind = "merged" | "live" | "unknown-base" | "unreadable";

// The newest commit a folder shares with main. "none": they share no history, as in a shallow clone.
export type MergeBase = { commit: string } | "none" | "unreadable";

export interface ClassifiedWorkspace {
  workspace: Workspace;
  kind: WorkspaceKind;
}

// Merged: every commit of it is on main. The main folder counts as live all the same, and so does one somebody holds.
export function classifyWorkspace(workspace: Workspace, base: MergeBase, forceLive: ReadonlySet<string>): ClassifiedWorkspace {
  if (base === "none") return { workspace, kind: "unknown-base" };
  if (base === "unreadable") return { workspace, kind: "unreadable" };
  const live = base.commit !== workspace.head || workspace.isMain || forceLive.has(workspace.path);
  return { workspace, kind: live ? "live" : "merged" };
}
