import type { Database } from "bun:sqlite";
import { change, type Edit } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { Result } from "../core/result";
import { recordEvents, toldEvents, type RecordCommit } from "./event-rules";
import { replacementEvents } from "../cards/confirmed";
import { listenerIn } from "../sessions/listeners";
import { stopWaiting, unsentIn } from "./unsent";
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
  // The markers of changes that were saved first on some computer.
  landed: readonly string[];
  marked?: readonly RecordCommit[];
}

// A clone that has the commits. The hub itself knows no Git.
export interface RecordHistory {
  contains(tip: string, commit: string): boolean;
  // Oldest first. Without `from`, all of them.
  commits(from: string | undefined, tip: string): Result<readonly RecordCommit[]>;
  // Without `from`, every document at the tip.
  documents(from: string | undefined, tip: string): Result<readonly DocumentChange[]>;
  // One document at `from`, then after each commit that changed it. "replaced": the way to this tip doesn't pass `from`.
  versions(path: string, from: string, tip: string): Result<readonly DocumentVersion[] | "replaced">;
}

export interface DocumentVersion {
  commit?: string;
  // Absent: it isn't there.
  text?: string;
  // Of the saved change that made it.
  marker?: string;
  // Who made it. The first one has nobody.
  person?: string;
  bySession?: string;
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
    return { ok: true, value: { from, tip, documents: { all: false, changes: changes.value }, marked: commits.value, landed: commits.value.flatMap(({ marker }) => marker ?? []),
      events: commits.value.flatMap((commit) => [...recordEvents(project, commit), ...toldEvents(project, commit)]) } };
  }
  // A read that began earlier, or a server that is behind.
  if (!reload || (from !== undefined && history.contains(from, tip))) return { ok: true, value: "older" };
  const all = history.documents(undefined, tip);
  if (!all.ok) return all;
  const commits = waiting.size ? history.commits(undefined, tip) : { ok: true as const, value: [] };
  if (!commits.ok) return commits;
  const own = commits.value.filter(({ marker }) => marker && waiting.has(marker)), landed = own.flatMap(({ marker }) => marker ?? []);
  const text = from === undefined ? "The board was read for the first time." : "The board was replaced on the remote and read again.";
  return { ok: true, value: { from, tip, documents: { all: true, changes: all.value }, landed, marked: commits.value, events: [{ project, kind: "board-loaded", text }, ...own.flatMap((commit) => toldEvents(project, commit))] } };
}

export function storedTip(hub: Hub, project: string): Result<string | undefined> {
  return read(hub, (db) => db.query<{ record_tip: string | null }, [string]>("SELECT record_tip FROM synced WHERE project = ?").get(project)?.record_tip ?? undefined);
}

export function freshEvents(db: Database, events: readonly NewEvent[]) {
  return events.filter(event => (event.kind !== "plan-moved" && event.kind !== "backlog-imported") || !event.spec ||
    !db.query("SELECT 1 FROM events WHERE project = ? AND kind = ? AND spec = ? LIMIT 1").get(event.project, event.kind, event.spec));
}

export const TIP_MOVED = "the hub's copy of the board moved meanwhile";

// Refused when the hub's tip is no longer the one the step starts from: whoever moved it stored those events. A change of
// this computer that landed stops waiting with the version that has it. Every version is stored with who made it, so news
// about it can name them.
export function storeStep(hub: Hub, project: string, { from, tip, documents, events, landed, marked }: RecordStep, lease?: Lease): Result<void> {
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
    const notices = marked && landed.length ? replacementEvents(project, marked, documents.changes, unsentIn(db, project)) : [];
    for (const marker of landed) stopWaiting(db, project, marker);
    // What a commit says to a session is kept only where that session listens.
    const fresh = freshEvents(db, events).filter(({ kind, toSession }) => kind !== "change-replaced" || (toSession !== undefined && listenerIn(db, toSession)));
    fresh.push(...notices);
    return { ok: true, value: undefined, events: fresh.length ? fresh : "bookkeeping" };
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
