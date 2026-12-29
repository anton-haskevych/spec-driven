import { hasCommit } from "../core/bring-commit";
import { findable } from "../core/spec-folders";
import type { Result } from "../core/result";
import { committedDocs, type CommittedDocs } from "../core/spec-docs";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import type { Git } from "../core/git";
import { changesBetween, FILES_LAYOUT, filesAt, type CommittedFiles } from "./committed-files";

// The spec documents of a commit. The hub keeps those of the newest main, so most commands ask Git nothing, and another
// commit only costs what is different in it.
export interface ReadingPlans {
  names: ReadonlySet<string>;
  joined?(name: string): boolean;
}

function neededForPlans(path: string, scope: ReadingPlans) {
  const root = path.match(/^((?:[^/]+\/)?docs\/specs\/[^/]+)\/(.+)$/);
  const name = root && findable(root[1]!);
  if (!name) return path.endsWith("/_playbook/settings.md");
  const file = root![2]!;
  if (scope.names.has(name) || file === "CLAUDE.md" || file === "code-map.md" || file.startsWith("in-flight/") || file.startsWith("reviews/")) return true;
  if (scope.joined?.(name)) return false;
  return file === "progress.md" || file === "revision.json" || file.startsWith("phases/");
}

export function documentsAt(git: Git, commit: string, scope?: ReadingPlans): Result<CommittedDocs> {
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!prefix.ok) return prefix;
  const include = scope && ((path: string) => neededForPlans(path, scope));
  const files = fromHub(git, (hub, project) => filesFrom(git, hub, project, commit, include)) ?? filesAt(git, commit, undefined, include);
  return files.ok ? { ok: true, value: committedDocs(commit, files.value, prefix.value) } : files;
}

interface Kept {
  // Of which commit the kept documents are.
  tip: string | null;
  layout: number | null;
  main: string | null;
}

function filesFrom(git: Git, hub: Hub, project: string, commit: string, include?: (path: string) => boolean): Result<CommittedFiles> {
  const found = read(hub, (db) => {
    const kept = db.query<Kept, [string]>("SELECT docs_tip AS tip, docs_layout AS layout, main_tip AS main FROM synced WHERE project = ?").get(project);
    const usable = kept?.layout === FILES_LAYOUT && kept.tip;
    const rows = usable && (!include || kept.tip === commit) ? db.query<{ path: string; body: string | null }, [string]>("SELECT path, body FROM main_documents WHERE project = ?").all(project) : [];
    return { kept, tip: usable || undefined, files: new Map(rows.filter(row => !include || include(row.path)).map(({ path, body }): [string, string | null] => [path, body])) };
  });
  if (!found.ok || (include && found.value.tip !== commit)) return filesAt(git, commit, undefined, include);
  const { kept, tip, files } = found.value;
  if (tip === commit) return { ok: true, value: files };
  const changed = tip !== undefined && hasCommit(git, tip) ? changesBetween(git, tip, commit) : undefined;
  if (!changed?.ok) {
    const all = filesAt(git, commit);
    if (all.ok && kept?.main === commit) bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: all.value });
    return all;
  }
  const { files: newer, gone } = changed.value;
  if (kept?.main === commit) bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: newer, gone });
  for (const path of gone) files.delete(path);
  for (const [path, text] of newer) files.set(path, text);
  return { ok: true, value: files };
}
