import { hasCommit } from "../core/local-commits";
import { SETTINGS_FILE } from "../playbook/settings";
import { findable } from "../core/spec-folders";
import type { Result } from "../core/result";
import { committedDocs, type CommittedDocs } from "../core/spec-docs";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import type { Git } from "../core/git";
import { changesBetween, FILES_LAYOUT, filesAt, type CommittedFiles, type Selection } from "./committed-files";

export interface ReadingPlans {
  names: ReadonlySet<string>;
  joined(settings: string | undefined): (name: string) => boolean;
}

function selected({ names, joined }: ReadingPlans, prefix: string): Selection {
  return { first: prefix + SETTINGS_FILE, include(settings) {
    const onBoard = joined(settings);
    return path => {
      if (!path.startsWith(prefix)) return false;
      const root = path.slice(prefix.length).match(/^((?:[^/]+\/)?docs\/specs\/[^/]+)\/(.+)$/);
      if (!root) return false;
      const name = findable(root[1]!);
      if (!name) return false;
      const file = root[2]!;
      if (names.has(name) || file === "CLAUDE.md" || file === "code-map.md" || file.startsWith("in-flight/") || file.startsWith("reviews/")) return true;
      return !onBoard(name);
    };
  } };
}

export function documentsAt(git: Git, commit: string, scope?: ReadingPlans): Result<CommittedDocs> {
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!prefix.ok) return prefix;
  const selection = scope && selected(scope, prefix.value);
  const files = fromHub(git, (hub, project) => selection ? namedFiles(hub, project, commit, selection) : filesFrom(git, hub, project, commit))
    ?? filesAt(git, commit, undefined, selection);
  return files.ok ? { ok: true, value: committedDocs(commit, files.value, prefix.value) } : files;
}

interface Kept {
  // Of which commit the kept documents are.
  tip: string | null;
  layout: number | null;
  main: string | null;
}

function namedFiles(hub: Hub, project: string, commit: string, selection: Selection): Result<CommittedFiles> | undefined {
  const paths = read(hub, db => {
    if (!current(db)) return;
    const first = db.query<{ body: string }, [string, string]>("SELECT body FROM main_documents WHERE project = ? AND path = ?").get(project, selection.first);
    const rows = db.query<{ path: string }, [string]>("SELECT path FROM main_documents WHERE project = ?").all(project);
    return { first: first?.body, rows };
  });
  if (!paths.ok || !paths.value) return;
  const include = selection.include(paths.value.first);
  const wanted = paths.value.rows.map(row => row.path).filter(path => path === selection.first || include(path));
  const result = read(hub, db => {
    if (!current(db)) return;
    const rows = db.query<{ path: string; body: string | null }, [string, string]>(
      "SELECT path, body FROM main_documents WHERE project = ? AND path IN (SELECT value FROM json_each(?))").all(project, JSON.stringify(wanted));
    return new Map(rows.map(({ path, body }) => [path, body]));
  });
  return result.ok && result.value ? { ok: true, value: result.value } : undefined;

  function current(db: Hub["db"]) {
    return db.query("SELECT 1 FROM synced WHERE project = ? AND docs_tip = ? AND docs_layout = ?").get(project, commit, FILES_LAYOUT);
  }
}

// Only a complete snapshot or a delta against one can update the shared cache.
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
    if (all.ok && kept?.main === commit) bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: all.value });
    return all;
  }
  const { files: newer, gone } = changed.value;
  if (kept?.main === commit) bookkeeping.keepMainDocuments(hub, project, { was: kept.tip, tip: commit, layout: FILES_LAYOUT, files: newer, gone });
  for (const path of gone) files.delete(path);
  for (const [path, text] of newer) files.set(path, text);
  return { ok: true, value: files };
}
