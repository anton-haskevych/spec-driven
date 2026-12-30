import type { Database } from "bun:sqlite";
import { processGone, processHolder } from "../core/pid-file";
import { gitCommonDir, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { bookkeeping, type FolderRow } from "../hub/change";
import { read, type Hub } from "../hub/open";
import type { Lease } from "../hub/lease";
import { fromHub, tellHub } from "./clone-hub";
import { LOOK_AGAIN_MS } from "./folder-rules";
import type { FolderFacts } from "./folders";

// What earlier looks found in the folders of this clone. Empty where there is no hub to ask, and then every folder is read.
export function knownFolders(git: Git): ReadonlyMap<string, FolderFacts> {
  const common = gitCommonDir(git);
  return (common.ok && fromHub(git, (hub) => foldersIn(hub, common.value))) || new Map();
}

// Whether a folder's turn has come. Commands read none of those themselves (shared-look.ts).
export const foldersWait = (db: Database, commonDir: string, now: number): boolean =>
  db.query("SELECT 1 FROM folders WHERE common_dir = ? AND max(coalesce(checked_at, 0), coalesce(unread_at, 0)) BETWEEN 1 AND ? LIMIT 1").get(commonDir, now - LOOK_AGAIN_MS) !== null;

// A read ends after 10 s and a look after 15 s. What a process holds that died is free at once.
const READ_MS = 30_000;
// Folders whose turn has come are read this often in a clone, whoever looks and however many do. A command ends long before
// that, so its end frees nothing.
const PERIOD_MS = 15_000;

// What only one look at a time does. Nobody waits for a turn that somebody else has. Without a hub there is nobody to share
// with, and everything is granted.
export interface FolderTurns {
  take(paths: readonly string[]): ReadonlySet<string>;
  // To find out what a new commit on main changed.
  takeMain(): boolean;
  // To read those that waited longest.
  takePeriod(): boolean;
  giveBack(): void;
}

export function folderTurns(git: Git, now: number): FolderTurns {
  const common = gitCommonDir(git), clone = common.ok ? common.value : "";
  const held: Lease[] = [];
  const taken = (names: readonly string[], ms: number, isFree?: (holder: string) => boolean): readonly Lease[] | undefined => {
    const leases = names.length ? fromHub(git, (hub) => bookkeeping.takeLeases(hub, names, processHolder(process.pid), now, ms, isFree)) : undefined;
    return leases?.ok ? leases.value : undefined;
  };
  const take = (names: readonly string[]) => {
    const leases = taken(names, READ_MS, processGone);
    held.push(...leases ?? []);
    return leases ? new Set(leases.map(({ name }) => name)) : new Set(names);
  };
  return {
    take: (paths) => { const mine = take(paths.map(readOf)); return new Set(paths.filter((path) => mine.has(readOf(path)))); },
    takeMain: () => take([`read main ${clone}`]).size > 0,
    takePeriod: () => (taken([`read turns ${clone}`], PERIOD_MS)?.length ?? 1) > 0,
    giveBack: () => { if (held.length) tellHub(git, (hub) => bookkeeping.giveBackLeases(hub, held.splice(0))); },
  };
}

const readOf = (path: string) => `read folder ${path}`;

// `now`: when the look began. What somebody read after that stays. `gone`: folders that this clone no longer has.
export function rememberFolders(git: Git, now: number, folders: ReadonlyMap<string, FolderFacts>, gone: readonly string[] = []): void {
  if (!folders.size && !gone.length) return;
  const common = gitCommonDir(git);
  if (common.ok) tellHub(git, (hub) => bookkeeping.rememberFolders(hub, common.value, now, [...folders].map(([path, facts]) => rowOf(path, facts)), gone));
}

function foldersIn(hub: Hub, commonDir: string): Map<string, FolderFacts> {
  const rows = read(hub, (db) => db.query<FolderRow, [string]>(`SELECT path, head, main, merge_base AS mergeBase, committed, edited, edited_specs AS editedSpecs,
    checked_at AS checkedAt, busy, unread_at AS unreadAt, unread_why AS unreadWhy FROM folders WHERE common_dir = ?`).all(commonDir));
  return new Map((rows.ok ? rows.value : []).map((row) => [row.path, factsIn(row)]));
}

function rowOf(path: string, { head, main, mergeBase, committed, files, unread }: FolderFacts): FolderRow {
  return { path, head, main, mergeBase, committed: JSON.stringify(committed), edited: files ? JSON.stringify(files.edited) : null,
    editedSpecs: files ? JSON.stringify(files.specs) : null, checkedAt: files?.at ?? null, busy: files?.busy ? 1 : 0,
    unreadAt: unread?.at ?? null, unreadWhy: unread?.why ?? null };
}

function factsIn({ head, main, mergeBase, committed, edited, editedSpecs, checkedAt, busy, unreadAt, unreadWhy }: FolderRow): FolderFacts {
  const files = checkedAt === null ? undefined : { at: checkedAt, busy: busy === 1, edited: names(edited), specs: names(editedSpecs) };
  return { head, main, mergeBase, committed: names(committed), ...(files && { files }), ...(unreadAt !== null && { unread: { at: unreadAt, why: unreadWhy ?? "" } }) };
}

function names(text: string | null): string[] {
  const list = text === null ? [] : parseJson(text);
  return Array.isArray(list) ? list.filter((each) => typeof each === "string") : [];
}
