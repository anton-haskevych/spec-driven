import { existsSync } from "node:fs";
import type { WorkspaceView } from "../board/inputs";
import { findSpecs, type SpecFolder } from "../core/spec-folders";
import { loadSpecStateFromFiles, type SpecState } from "../core/spec-state";
import { nodesFromSpecs, type SpecNode } from "../graph/nodes";
import type { WorkspaceScan } from "./scan";

// Each live worktree's own state of the specs it changed. findSpecs requires CLAUDE.md, so a spec folder
// that lost it (deleted or renamed on the branch) is skipped. A joined spec has one copy, on the record,
// so a worktree's frozen boxes never overlay it.
export function loadWorkspaceViews(scans: readonly WorkspaceScan[], baseNodes: ReadonlyMap<string, SpecNode>, isJoined: (spec: string) => boolean = () => false): WorkspaceView[] {
  return workspaceStates(scans, spec => !isJoined(spec)).map(view => {
    const missing = [...view.states.keys()].filter(name => !baseNodes.has(name));
    return { ...view, branchOnly: branchOnlyNodes(view.states, missing) };
  });
}

export function workspaceStates(scans: readonly WorkspaceScan[], include: (spec: string) => boolean) {
  return scans.map(({ workspace, specs }) => {
    const folders = existsSync(workspace.path) ? specs.filter(include).flatMap((name) => findSpecs(workspace.path, name)) : [];
    const states = new Map<string, SpecState<SpecFolder>>();
    for (const folder of folders) if (!states.has(folder.name)) states.set(folder.name, loadSpecStateFromFiles(folder));
    return {
      path: workspace.path,
      ...(workspace.branch ? { branch: workspace.branch } : {}),
      isMain: workspace.isMain,
      states,
    };
  });
}

// Only a spec that this worktree changed can wait for one that main doesn't have.
function branchOnlyNodes(states: ReadonlyMap<string, SpecState<SpecFolder>>, names: readonly string[]): Map<string, SpecNode> {
  if (names.length === 0) return new Map();
  const nodes = nodesFromSpecs([...states.values()].map(({ spec }) => spec), { marks: () => undefined });
  return new Map(names.flatMap((name) => {
    const node = nodes.get(name);
    return node ? [[name, node] as const] : [];
  }));
}
