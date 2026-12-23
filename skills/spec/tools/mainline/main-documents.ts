import { rmSync } from "node:fs";
import { hasCommit } from "../core/bring-commit";
import type { Result } from "../core/result";
import { committedDocs, type CommittedDocs } from "../core/spec-docs";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import { gitCommonDir, stateDirIn, type Git } from "../core/git";
import { changesBetween, FILES_LAYOUT, filesAt, type CommittedFiles } from "./committed-files";

// The spec documents of a commit. The hub keeps those of the newest main, so most commands ask Git nothing, and another
// commit only costs what is different in it.
export function documentsAt(git: Git, commit: string): Result<CommittedDocs> {
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!prefix.ok) return prefix;
  const files = fromHub(git, (hub, project) => filesFrom(git, hub, project, commit)) ?? filesAt(git, commit);
  return files.ok ? { ok: true, value: committedDocs(commit, files.value, prefix.value) } : files;
}

interface Kept {
  // Of which commit the kept documents are.
  tip: string | null;
  layout: number | null;
  main: string | null;
}

function filesFrom(git: Git, hub: Hub, project: string, commit: string): Result<CommittedFiles> {
  const found = read(hub, (db) => {
    const kept = db.query<Kept, [string]>("SELECT docs_tip AS tip, docs_layout AS layout, main_tip AS main FROM synced WHERE project = ?").get(project);
    const usable = kept?.layout === FILES_LAYOUT && kept.tip;
    const rows = usable ? db.query<{ path: string; body: string | null }, [string]>("SELECT path, body FROM main_documents WHERE project = ?").all(project) : [];
    return { kept, tip: usable || undefined, files: new Map(rows.map(({ path, body }): [string, string | null] => [path, body])) };
  });
  if (!found.ok) return filesAt(git, commit);
  const { kept, tip, files } = found.value;
  if (tip === commit) return { ok: true, value: files };
  const changed = tip !== undefined && hasCommit(git, tip) ? changesBetween(git, tip, commit) : undefined;
  if (!changed?.ok) {
    const all = filesAt(git, commit);
    if (all.ok && kept?.main === commit) {
      bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: all.value });
      removeOldCopies(git);
    }
    return all;
  }
  const { files: newer, gone } = changed.value;
  if (kept?.main === commit) bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: newer, gone });
  for (const path of gone) files.delete(path);
  for (const [path, text] of newer) files.set(path, text);
  return { ok: true, value: files };
}

// Plugins before 2.101 kept main's documents and the board as files.
function removeOldCopies(git: Git): void {
  const common = gitCommonDir(git);
  if (common.ok) for (const name of ["base", "record"]) rmSync(stateDirIn(common.value, name), { recursive: true, force: true });
}
