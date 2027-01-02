import type { Database } from "bun:sqlite";
import { digest } from "../core/digest";
import { processGone } from "../core/pid-file";
import { change } from "../hub/change";
import { holding } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { listsIn } from "../pr/seen-pulls";
import { blockedSpecs } from "./blocked-specs";
import type { SettleEnding } from "./settle-ending";

// Whether anything moved since a settle last looked at all of a project. Every time here is that of a read of the PRs,
// because a settle judges by one.

// Raise it when a rule of proof or release changes. Two versions beside each other then judge once each, and not in turns.
const SETTLE_RULES = 1;

// What a settle can't notice is looked at again after five minutes: a commit that arrives late,
// a Git call that failed unseen.
const AGAIN_MS = 5 * 60_000;

export const settleLease = (project: string) => `settle ${project}`;

interface Judged { startedFor: number; stamp: string | null; againAt: number | null }

// No settle judges by these, and CI alone changes all the time. Whatever else a PR gets counts by itself.
const judgedPart = ({ checks: _checks, review: _review, reviewIds: _ids, labels: _labels, author: _author, url: _url, ...pr }: PrRow) => pr;

// All that the hub knows and a settle judges by. Main's documents follow from its tip.
function stampIn(db: Database, project: string): string {
  const tips = db.query("SELECT record_tip, main_name, main_tip FROM synced WHERE project = ?").get(project);
  const { open, recent } = listsIn(db, project);
  return digest([tips, toPrRows(open, recent).map(judgedPart), [...blockedSpecs(db, project)].sort()]);
}

export const stampOf = (hub: Hub, project: string) => read(hub, (db) => stampIn(db, project));

// True: this caller starts one, and nobody else does for this read. One that never comes up or dies leaves no stamp, so the
// next read finds the same work.
export function mayStartSettle(hub: Hub, project: string, at: number, now: number): boolean {
  // Nearly every round ends here, and nobody waits for it.
  const due = read(hub, (db) => isDue(db, project, at));
  if (!due.ok || !due.value) return false;
  const isMine = change(hub, (db) => {
    const settling = holding(db, settleLease(project), now);
    const isOurs = !(settling && !processGone(settling.holder)) && isDue(db, project, at);
    if (isOurs) db.run(`INSERT INTO judged_projects (project, rules, started_for) VALUES (?, ?, ?)
      ON CONFLICT (project, rules) DO UPDATE SET started_for = excluded.started_for`, [project, SETTLE_RULES, at]);
    return { ok: true, value: isOurs, events: "bookkeeping" };
  });
  return isMine.ok && isMine.value;
}

function isDue(db: Database, project: string, at: number): boolean {
  const judged = db.query<Judged, [string, number]>("SELECT started_for AS startedFor, stamp, again_at AS againAt FROM judged_projects WHERE project = ? AND rules = ?").get(project, SETTLE_RULES);
  if (!judged) return true;
  if (judged.startedFor >= at) return false;
  return judged.againAt === null || judged.againAt <= at || judged.stamp !== stampIn(db, project);
}

// `stamp` is from before the settle looked. What changed since then, also by its own write, starts one more.
export function noteJudged(db: Database, project: string, at: number, stamp: string, { nextRead }: SettleEnding): void {
  db.run(`INSERT INTO judged_projects (project, rules, started_for, stamp, again_at) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (project, rules) DO UPDATE SET started_for = max(started_for, ?3), stamp = ?4, again_at = ?5`,
  [project, SETTLE_RULES, at, stamp, nextRead ? at + 1 : at + AGAIN_MS]);
}
