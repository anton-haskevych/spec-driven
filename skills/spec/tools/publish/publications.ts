import { creditDocuments } from "./doc-receipts";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import { isHeld, type Lease } from "../hub/lease";
import { inHub, read } from "../hub/open";
import type { Progress } from "./save-attempt";

// How far publishing a branch's documents got, so that whoever tries again after a lost answer checks the remote and doesn't
// send twice. One command at a time per branch.

export interface Publishing { commonDir: string; branch: string; key: string; lease?: Lease }

export const OCCUPIED = "publication in progress or ownership changed. Preserve the original save.";
const RESOLVING = "An earlier resolution is unfinished. In the original session, repeat its resolve-docs command with --push, keeping the same spec name if supplied.";

// Far longer than a push and its hooks take. The process's number can belong to somebody else by now.
const LONGEST_MS = 30 * 60_000;

interface Row { key: string; sender: string | null; progress: string | null; at: number }

export interface Begun {
  // What an earlier try left unfinished.
  prior?: Progress;
  // Another command began it.
  isForeign: boolean;
}

// `adopts`: what another command left may be settled by this one. A resolution goes on in its own tree, as long as somebody
// may still be at it.
export function begin({ commonDir, branch, key }: Publishing, { adopts = false, now = Date.now(), sender = processHolder(process.pid) } = {}): Result<Begun> {
  return inHub((hub) => change<Begun>(hub, (db) => {
    const row = db.query<Row, [string, string]>("SELECT key, sender, progress, at FROM publications WHERE common_dir = ? AND branch = ?").get(commonDir, branch);
    const isBusy = row?.sender != null && row.sender !== sender && !processGone(row.sender) && now - row.at < LONGEST_MS;
    const saved = row?.progress == null ? undefined : parseJson(row.progress), prior = isProgress(saved) ? saved : undefined;
    const isForeign = prior !== undefined && (prior.ownerKey ?? row?.key) !== key;
    if (isBusy || (row?.progress != null && !prior) || (isForeign && !adopts)) return { ok: false, reason: OCCUPIED };
    if (isForeign && prior.resolution && now - row!.at < LONGEST_MS) return { ok: false, reason: RESOLVING };
    if (isForeign && (prior.pending || prior.accepted)) prior.ownerKey ??= row!.key;
    db.run("INSERT OR REPLACE INTO publications (common_dir, branch, key, sender, progress, at) VALUES (?, ?, ?, ?, ?, ?)",
      [commonDir, branch, key, sender, prior ? JSON.stringify(prior) : null, now]);
    return { ok: true, value: { isForeign, ...(prior && { prior }) }, events: "bookkeeping" };
  }));
}

// Without progress everything it began is done, or nothing was sent.
export const note = (publishing: Publishing, progress: Progress | undefined, now = Date.now(), sender = processHolder(process.pid)): Result<void> =>
  edit(publishing, sender, "progress = ?, at = ?", [progress === undefined ? null : JSON.stringify(progress), now], progress);

// The next command may go on with it.
export const leave = (publishing: Publishing, sender = processHolder(process.pid)): Result<void> => edit(publishing, sender, "sender = ?", [null]);

export function isMine({ commonDir, branch, key }: Publishing, sender = processHolder(process.pid)): boolean {
  const mine = inHub((hub) => read(hub, (db) => db.query("SELECT 1 FROM publications WHERE common_dir = ? AND branch = ? AND key = ? AND sender = ?").get(commonDir, branch, key, sender) !== null));
  return mine.ok && mine.value;
}

export function isUnfinished({ commonDir, branch }: Omit<Publishing, "key">, owns?: (path: string) => boolean): boolean {
  const found = inHub((hub) => read(hub, (db) => db.query<{ progress: string }, [string, string]>(
    "SELECT progress FROM publications WHERE common_dir = ? AND branch = ? AND progress IS NOT NULL").get(commonDir, branch)));
  if (!found.ok) throw Error(found.reason);
  if (!found.value || !owns) return !!found.value;
  const progress = parseJson(found.value.progress);
  if (!isProgress(progress)) throw Error("unreadable publication progress");
  const documents = progress.pending?.documents ?? progress.receipt;
  if (documents?.requestId && requireValueForRequest(documents.requestId, commonDir)) return false;
  return !documents || documents.paths.some(owns);
}

function requireValueForRequest(id: string, common: string) {
  const row = inHub(hub => read(hub, db => db.query("SELECT 1 FROM document_saves WHERE id=? AND common_dir=?").get(id, common)));
  return row.ok && !!row.value;
}

function edit({ commonDir, branch, key, lease }: Publishing, sender: string, set: string, values: (string | number | null)[], progress?: Progress): Result<void> {
  return inHub((hub) => change(hub, (db) => {
    if (lease && !isHeld(db, lease)) return { ok: false, reason: OCCUPIED };
    if (!db.run(`UPDATE publications SET ${set} WHERE common_dir = ? AND branch = ? AND key = ? AND sender = ?`, [...values, commonDir, branch, key, sender]).changes) return { ok: false, reason: OCCUPIED };
    const attempt = progress?.pending;
    if (attempt?.documents?.requestId) db.run("UPDATE document_saves SET expected=?, proposal=? WHERE id=?",
      [attempt.expected, attempt.commit, attempt.documents.requestId]);
    if (progress?.receipt) creditDocuments(db, commonDir, branch, progress.receipt);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
}

const isProgress = (value: unknown): value is Progress =>
  isRecord(value) && typeof value.source === "string" && fullCommit(value.source) && Array.isArray(value.warnings);
