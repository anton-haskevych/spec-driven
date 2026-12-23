import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import { inHub, read } from "../hub/open";
import type { Progress } from "./save-attempt";

// How far publishing a branch's documents got, so that whoever tries again after a lost answer checks the remote and doesn't
// send twice. One command at a time per branch.

export interface Publishing { commonDir: string; branch: string; key: string }

export const OCCUPIED = "publication in progress or ownership changed. Preserve the original save.";

// Far longer than a push and its hooks take. The process's number can belong to somebody else by now.
const LONGEST_MS = 30 * 60_000;

interface Row { key: string; sender: string | null; progress: string | null; at: number }

// Answers with what an earlier try of the same author left unfinished.
export function begin({ commonDir, branch, key }: Publishing, now = Date.now(), sender = processHolder(process.pid)): Result<Progress | undefined> {
  return inHub((hub) => change<Progress | undefined>(hub, (db) => {
    const row = db.query<Row, [string, string]>("SELECT key, sender, progress, at FROM publications WHERE common_dir = ? AND branch = ?").get(commonDir, branch);
    const isBusy = row?.sender != null && row.sender !== sender && !processGone(row.sender) && now - row.at < LONGEST_MS;
    const saved = row?.progress == null ? undefined : parseJson(row.progress), prior = isProgress(saved) ? saved : undefined;
    if (isBusy || (row?.progress != null && (!prior || row.key !== key))) return { ok: false, reason: OCCUPIED };
    db.run("INSERT OR REPLACE INTO publications (common_dir, branch, key, sender, progress, at) VALUES (?, ?, ?, ?, ?, ?)",
      [commonDir, branch, key, sender, row?.progress ?? null, now]);
    return { ok: true, value: prior, events: "bookkeeping" };
  }));
}

// Without progress everything it began is done, or nothing was sent.
export const note = (publishing: Publishing, progress: Progress | undefined, now = Date.now(), sender = processHolder(process.pid)): Result<void> =>
  edit(publishing, sender, "progress = ?, at = ?", [progress === undefined ? null : JSON.stringify(progress), now]);

// The next command may go on with it.
export const leave = (publishing: Publishing, sender = processHolder(process.pid)): Result<void> => edit(publishing, sender, "sender = ?", [null]);

export function isMine({ commonDir, branch, key }: Publishing, sender = processHolder(process.pid)): boolean {
  const mine = inHub((hub) => read(hub, (db) => db.query("SELECT 1 FROM publications WHERE common_dir = ? AND branch = ? AND key = ? AND sender = ?").get(commonDir, branch, key, sender) !== null));
  return mine.ok && mine.value;
}

export function isUnfinished({ commonDir, branch }: Omit<Publishing, "key">): boolean {
  const found = inHub((hub) => read(hub, (db) => db.query("SELECT 1 FROM publications WHERE common_dir = ? AND branch = ? AND progress IS NOT NULL").get(commonDir, branch) !== null));
  if (!found.ok) throw Error(found.reason);
  return found.value;
}

function edit({ commonDir, branch, key }: Publishing, sender: string, set: string, values: (string | number | null)[]): Result<void> {
  return inHub((hub) => change(hub, (db) => db.run(`UPDATE publications SET ${set} WHERE common_dir = ? AND branch = ? AND key = ? AND sender = ?`, [...values, commonDir, branch, key, sender]).changes
    ? { ok: true, value: undefined, events: "bookkeeping" } : { ok: false, reason: OCCUPIED }));
}

const isProgress = (value: unknown): value is Progress =>
  isRecord(value) && typeof value.source === "string" && fullCommit(value.source) && Array.isArray(value.warnings);
