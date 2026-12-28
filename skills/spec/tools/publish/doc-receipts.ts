import type { Database } from "bun:sqlite";
import { claimOriginKey } from "../claims/managed-store";
import { gitCommonDir, type Git } from "../core/git";
import { inHub, read } from "../hub/open";
import { changedPaths, requireValue } from "./save-scope";

export interface DocumentDelta {
  source: string;
  base: string;
  paths: string[];
  bases: Record<string, string>;
}

export interface Receipt extends DocumentDelta {
  requestId?: string;
  origin: string;
  landed: string;
}

export function creditDocuments(db: Database, common: string, branch: string, receipt: Receipt) {
  if (receipt.requestId) {
    const credited = db.run(`UPDATE document_saves SET landed=?, reason=NULL, held=0, cleanup=coalesce(cleanup,'pins')
      WHERE id=? AND common_dir=? AND (landed IS NULL OR landed=?)`, [receipt.landed, receipt.requestId, common, receipt.landed]);
    if (!credited.changes) throw Error("document request changed");
  }
  const write = db.query("INSERT OR REPLACE INTO doc_receipts (common_dir, origin, branch, path, base, source, landed) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const path of receipt.paths)
    write.run(common, receipt.origin, branch, path, receipt.bases[path] ?? receipt.base, receipt.source, receipt.landed);
}

interface Accepted { path: string; source: string; landed: string; origin: string }

export function receipts(git: Git, branch: string, owns: (path: string) => boolean) {
  const common = requireValue(gitCommonDir(git));
  const rows = requireValue(inHub(hub => read(hub, db => db.query<Accepted, [string, string]>(
    "SELECT path, source, landed, origin FROM doc_receipts WHERE common_dir = ? AND branch = ?"
  ).all(common, branch)))).filter(row => owns(row.path));
  if (!rows.length) return [];
  const origin = requireValue(claimOriginKey(git));
  if (!origin) throw Error("cannot verify publication destination");
  return rows.filter(row => row.origin === origin);
}

function ancestor(git: Git, earlier: string, later: string) {
  const result = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", earlier, later]);
  if (result.code > 1 || result.code < 0) throw Error("cannot verify publication ancestry");
  return result.code === 0;
}

export function documentDelta(git: Git, branch: string, tip: string, source: string, base: string, owns: (path: string) => boolean): DocumentDelta {
  const pending = new Set(changedPaths(git, base, source).filter(owns));
  const bases: Record<string, string> = {};
  const groups = Map.groupBy(receipts(git, branch, owns), row => row.source);
  for (const [local, rows] of groups) {
    if (!ancestor(git, local, source) || ancestor(git, local, base)) continue;
    const incorporated = new Set<string>();
    for (const landed of new Set(rows.map(row => row.landed))) {
      if (!ancestor(git, landed, tip)) throw Error("cannot confirm previously published documents on origin");
      if (ancestor(git, landed, base)) incorporated.add(landed);
    }
    const changed = new Set(changedPaths(git, local, source));
    for (const { path, landed } of rows) {
      if (incorporated.has(landed)) continue;
      pending.delete(path);
      bases[path] = local;
      if (changed.has(path)) pending.add(path);
    }
  }
  return { source, base, paths: [...pending], bases };
}

export function uncredited(git: Git, paths: string[]): string[] {
  if (!paths.length) return paths;
  const branch = git.out(["symbolic-ref", "-q", "--short", "HEAD"]);
  if (!branch.ok) return paths;
  const accepted = receipts(git, branch.value, path => paths.includes(path));
  if (!accepted.length) return paths;
  const tip = "refs/remotes/origin/" + branch.value;
  const settled = new Set<string>();
  for (const [local, rows] of Map.groupBy(accepted, row => row.source)) {
    if (!ancestor(git, local, "HEAD")) continue;
    const changed = new Set(changedPaths(git, local, "HEAD"));
    for (const [landed, group] of Map.groupBy(rows, row => row.landed)) {
      if (!ancestor(git, landed, tip)) continue;
      for (const { path } of group) if (!changed.has(path)) settled.add(path);
    }
  }
  return paths.filter(path => !settled.has(path));
}
