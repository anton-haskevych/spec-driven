import { basename, relative } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { findSpecs } from "../core/spec-folders";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { scanWorkspaces } from "../workspaces/scan";
import type { JoinCopy } from "./join";

// Each live worktree of this clone whose copy of the spec differs from the default branch's.
export async function readTreeCopies(git: Git, asyncRunner: AsyncRunner, baseSha: string, spec: string, landed?: (head: string) => boolean): Promise<Result<JoinCopy[]>> {
  const scanned = await scanWorkspaces(git, asyncRunner, baseSha, new Set());
  if (!scanned.ok) return { ok: false, reason: `can't read the worktrees: ${scanned.reason}` };
  const copies: JoinCopy[] = [];
  for (const { workspace, specs } of scanned.value.scans) {
    if (!specs.includes(spec)) continue;
    const folder = findSpecs(workspace.path, spec)[0];
    if (!folder) continue;
    if (landed) {
      const path = relative(workspace.path, folder.dir);
      const status = git.out(["-C", workspace.path, "status", "--porcelain", "--", path]);
      if (!status.ok) return status;
      if (!status.value) {
        if (landed(workspace.head)) continue;
        const changed = git.run(["-C", workspace.path, "diff", "--quiet", baseSha + "..." + workspace.head,
          "--", path + "/progress.md", path + "/phases"]);
        if (changed.code === 0) continue;
        if (changed.code !== 1) return { ok: false, reason: "Cannot compare the plan in " + workspace.path };
      }
    }
    copies.push({ tree: basename(workspace.path), head: workspace.head, state: loadSpecStateFromFiles(folder) });
  }
  return { ok: true, value: copies };
}
