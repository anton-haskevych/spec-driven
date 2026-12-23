import type { Database } from "bun:sqlite";
import { change, type Edit } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { Result } from "../core/result";
import { recordEvents, type RecordCommit } from "./event-rules";
import { stopWaiting } from "./unsent";
import { viewOfTexts, type RecordView } from "./view";

export interface DocumentChange {
  path: string;
  // Absent: the document is gone.
  text?: string;
  version?: string;
}

// The way from the tip the hub has to a newer one.
export interface RecordStep {
  from: string | undefined;
  tip: string;
  // `all`: these are all documents, and what the hub has is replaced.
  documents: { all: boolean; changes: readonly DocumentChange[] };
  events: readonly NewEvent[];
  // Changes that were saved first on some computer, with what their commits say.
  landed: readonly Landed[];
}

export interface Landed { marker: string; events: readonly NewEvent[] }

// A clone that has the commits. The hub itself knows no Git.
export interface RecordHistory {
  contains(tip: string, commit: string): boolean;
  // Oldest first. Without `from`, all of them.
  commits(from: string | undefined, tip: string): Result<readonly RecordCommit[]>;
  // Without `from`, every document at the tip.
  documents(from: string | undefined, tip: string): Result<readonly DocumentChange[]>;
}

// `older`: the hub already has more. `same`: there is nothing to do. A command only goes forward (`reload: false`). A
// round also takes a record that was replaced on the remote. It finds only the changes that wait here in it (`waiting`),
// because everything else in its history is no news.
export function stepTo(history: RecordHistory, project: string, from: string | undefined, tip: string, reload: boolean, waiting: ReadonlySet<string> = new Set()): Result<RecordStep | "same" | "older"> {
  if (from === tip) return { ok: true, value: "same" };
  if (from !== undefined && history.contains(tip, from)) {
    const commits = history.commits(from, tip);
    if (!commits.ok) return commits;
    const changes = history.documents(from, tip);
    if (!changes.ok) return changes;
    const news = commits.value.map((commit) => ({ marker: commit.marker, events: recordEvents(project, commit) }));
    return { ok: true, value: { from, tip, documents: { all: false, changes: changes.value }, landed: news.flatMap(({ marker, events }) => marker ? [{ marker, events }] : []),
      events: news.flatMap(({ marker, events }) => marker ? [] : events) } };
  }
  // A read that began earlier, or a server that is behind.
  if (!reload || (from !== undefined && history.contains(from, tip))) return { ok: true, value: "older" };
  const all = history.documents(undefined, tip);
  if (!all.ok) return all;
  const commits = waiting.size ? history.commits(undefined, tip) : { ok: true as const, value: [] };
  if (!commits.ok) return commits;
  const landed = commits.value.flatMap(({ marker }) => marker && waiting.has(marker) ? [{ marker, events: [] }] : []);
  const text = from === undefined ? "The board was read for the first time." : "The board was replaced on the remote and read again.";
  return { ok: true, value: { from, tip, documents: { all: true, changes: all.value }, landed, events: [{ project, kind: "board-loaded", text }] } };
}

export function storedTip(hub: Hub, project: string): Result<string | undefined> {
  return read(hub, (db) => db.query<{ record_tip: string | null }, [string]>("SELECT record_tip FROM synced WHERE project = ?").get(project)?.record_tip ?? undefined);
}

export const TIP_MOVED = "the hub's copy of the board moved meanwhile";

// Refused when the hub's tip is no longer the one the step starts from: whoever moved it stored those events. A change of
// this computer that landed stops waiting with the version that has it. It was told when it was saved.
export function storeStep(hub: Hub, project: string, { from, tip, documents, events, landed }: RecordStep, lease?: Lease): Result<void> {
  return change(hub, (db): Edit<void> => {
    if (lease && !isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    db.run("INSERT INTO synced (project) VALUES (?) ON CONFLICT (project) DO NOTHING", [project]);
    const moved = db.run("UPDATE synced SET record_tip = ? WHERE project = ? AND record_tip IS ?", [tip, project, from ?? null]);
    if (moved.changes !== 1) return { ok: false, reason: TIP_MOVED };
    if (documents.all) db.run("DELETE FROM documents WHERE project = ?", [project]);
    const put = db.query("INSERT INTO documents (project, path, version, body) VALUES (?, ?, ?, ?) ON CONFLICT (project, path) DO UPDATE SET version = excluded.version, body = excluded.body");
    for (const { path, text, version } of documents.changes) {
      if (text === undefined || version === undefined) db.run("DELETE FROM documents WHERE project = ? AND path = ?", [project, path]);
      else put.run(project, path, version, text);
    }
    const news = landed.flatMap((change) => stopWaiting(db, project, change.marker) ? [] : change.events);
    const all = [...events, ...news];
    return { ok: true, value: undefined, events: all.length ? all : "bookkeeping" };
  });
}

// What the remote confirmed, without anything this machine still has to send.
export function confirmedRecord(hub: Hub, project: string, wanted: (path: string) => boolean = () => true): Result<RecordView> {
  return read(hub, (db) => confirmedIn(db, project, wanted));
}

export function confirmedIn(db: Database, project: string, wanted: (path: string) => boolean = () => true): RecordView {
  const tip = db.query<{ record_tip: string | null }, [string]>("SELECT record_tip FROM synced WHERE project = ?").get(project)?.record_tip;
  const rows = db.query<{ path: string; body: string }, [string]>("SELECT path, body FROM documents WHERE project = ?").all(project);
  return viewOfTexts(new Map(rows.filter(({ path }) => wanted(path)).map(({ path, body }) => [path, body])), tip ? { kind: "at", sha: tip } : { kind: "absent" });
}
