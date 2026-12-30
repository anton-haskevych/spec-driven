import { gitCommonDir, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { bookkeeping, type FolderRow } from "../hub/change";
import { read, type Hub } from "../hub/open";
import type { Lease } from "../hub/lease";
import { fromHub, tellHub } from "./clone-hub";
import type { FolderFacts } from "./folders";

// What earlier looks found in the folders of this clone. Empty where there is no hub to ask, and then every folder is read.
export function knownFolders(git: Git): ReadonlyMap<string, FolderFacts> {
  const common = gitCommonDir(git);
  return (common.ok && fromHub(git, (hub) => foldersIn(hub, common.value))) || new Map();
}

// A zero-duration lease orders overlapping scans without making one wait for another.
export function beginFolderScan(git: Git, now: number): Lease | undefined {
  const common = gitCommonDir(git);
  if (!common.ok) return;
  return fromHub(git, hub => {
    const turn = bookkeeping.takeLease(hub, "folder-scan:" + common.value, hub.id, now, 0);
    return turn.ok ? turn.value : undefined;
  });
}

export function rememberFolders(git: Git, scan: Lease, listed: readonly string[], folders: ReadonlyMap<string, FolderFacts>): void {
  const common = gitCommonDir(git);
  if (common.ok) tellHub(git, hub => bookkeeping.rememberFolders(hub, common.value, scan, listed, [...folders].map(([path, facts]) => rowOf(path, facts))));
}

function foldersIn(hub: Hub, commonDir: string): Map<string, FolderFacts> {
  const rows = read(hub, (db) => db.query<FolderRow, [string]>(`SELECT path, head, main, merge_base AS mergeBase, committed, edited, edited_specs AS editedSpecs,
    checked_at AS checkedAt, busy FROM folders WHERE common_dir = ?`).all(commonDir));
  return new Map((rows.ok ? rows.value : []).map((row) => [row.path, factsIn(row)]));
}

function rowOf(path: string, { head, main, mergeBase, committed, files }: FolderFacts): FolderRow {
  return { path, head, main, mergeBase, committed: JSON.stringify(committed), edited: files ? JSON.stringify(files.edited) : null,
    editedSpecs: files ? JSON.stringify(files.specs) : null, checkedAt: files?.at ?? null, busy: files?.busy ? 1 : 0 };
}

function factsIn({ head, main, mergeBase, committed, edited, editedSpecs, checkedAt, busy }: FolderRow): FolderFacts {
  const files = checkedAt === null ? undefined : { at: checkedAt, busy: busy === 1, edited: names(edited), specs: names(editedSpecs) };
  return { head, main, mergeBase, committed: names(committed), ...(files && { files }) };
}

function names(text: string | null): string[] {
  const list = text === null ? [] : parseJson(text);
  return Array.isArray(list) ? list.filter((each) => typeof each === "string") : [];
}
