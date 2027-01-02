import type { Database } from "bun:sqlite";
import { digest } from "../core/digest";
import { processGone } from "../core/pid-file";
import { change } from "../hub/change";
import { holding } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { listsIn } from "../pr/seen-pulls";
import { blockedSpecs } from "./blocked-specs";
import { SETTLE_RULES, type SettleEnding } from "./settle-ending";
import { stuckIn } from "./stuck-specs";
import { DAILY, firstTry, stillStuck } from "./stuck-specs-rules";

// Whether anything moved since a settle last looked at all of a project, or a time has come. `startedFor` is a read of the PRs.
// `againAt` is a time of the clock, and null means with the next read.

export const settleLease = (project: string) => `settle ${project}`;

interface Row { startedFor: number; stamp: string | null; againAt: number | null }

// No settle judges by these, and CI alone changes all the time. Whatever else a PR gets counts by itself.
const judgedPart = ({ checks: _checks, review: _review, reviewIds: _ids, labels: _labels, author: _author, url: _url, ...pr }: PrRow) => pr;

// What a settle judges by, as the hub had it at one moment.
interface Seen { stamp: string; blocked: ReadonlySet<string> }

// All that the hub knows and a settle judges by. Main's documents follow from its tip.
function seenIn(db: Database, project: string): Seen {
  const tips = db.query("SELECT record_tip, main_name, main_tip FROM synced WHERE project = ?").get(project);
  const { open, recent } = listsIn(db, project), blocked = blockedSpecs(db, project);
  return { stamp: digest([tips, toPrRows(open, recent).map(judgedPart), [...blocked].sort()]), blocked };
}

export const seenNow = (hub: Hub, project: string) => read(hub, (db) => seenIn(db, project));

// True: this caller starts one, and nobody else does for this read or this time. One that never comes up or dies leaves no time,
// so the next read starts another.
export function mayStartSettle(hub: Hub, project: string, readAt: number, now: number): boolean {
  // Nearly every round ends here, and nobody waits for it.
  const due = read(hub, (db) => isDue(db, project, readAt, now));
  if (!due.ok || !due.value) return false;
  const isMine = change(hub, (db) => {
    const settling = holding(db, settleLease(project), now);
    const isOurs = !(settling && !processGone(settling.holder)) && isDue(db, project, readAt, now);
    if (isOurs) db.run(`INSERT INTO judged_projects (project, rules, started_for) VALUES (?, ?, ?)
      ON CONFLICT (project, rules) DO UPDATE SET started_for = excluded.started_for, again_at = NULL`, [project, SETTLE_RULES, readAt]);
    return { ok: true, value: isOurs, events: "bookkeeping" };
  });
  return isMine.ok && isMine.value;
}

function isDue(db: Database, project: string, readAt: number, now: number): boolean {
  const judged = db.query<Row, [string, number]>("SELECT started_for AS startedFor, stamp, again_at AS againAt FROM judged_projects WHERE project = ? AND rules = ?").get(project, SETTLE_RULES);
  if (!judged) return true;
  const { againAt } = judged;
  // No settle asks for a later time than a day, so the clock went back.
  if (againAt !== null && (againAt <= now || againAt > now + DAILY)) return true;
  if (judged.startedFor >= readAt) return false;
  return againAt === null || judged.stamp !== seenIn(db, project).stamp;
}

// What a settle found out about merges, for whoever reads Git's answers and asks nothing.
export interface LookedAt {
  // Nothing moved since, and Git answered.
  isCurrent: boolean;
  unanswerable: ReadonlySet<string>;
}

export function lookedAt(db: Database, project: string): LookedAt {
  const row = db.query<{ stamp: string | null; unanswerable: string | null }, [string, number]>("SELECT stamp, unanswerable FROM judged_projects WHERE project = ? AND rules = ?").get(project, SETTLE_RULES);
  if (!row?.unanswerable) return { isCurrent: false, unanswerable: new Set() };
  return { isCurrent: row.stamp === seenIn(db, project).stamp, unanswerable: new Set(JSON.parse(row.unanswerable) as string[]) };
}

// `seen` is from before the settle looked. What changed since then, also by its own write, starts one more. A claim can come and
// go meanwhile, and then only the settle knows that it passed the spec over. What is stuck is read here and not before the settle,
// because somebody can hear of it meanwhile.
export function noteJudged(db: Database, project: string, { readAt, began }: { readAt: number; began: number }, { stamp, blocked }: Seen, { end, why, again, stuck = new Map(), withheld, passedOver, unanswerable }: SettleEnding): void {
  const isMissed = [...passedOver ?? []].some((spec) => !blocked.has(spec));
  const before = stuckIn(db, project), rows = withheld ? stillStuck(before, { stuck, withheld }, began) : before;
  const againAt = Math.min(began + again, firstTry(rows, began) ?? Infinity);
  db.run(`INSERT INTO judged_projects (project, rules, started_for, stamp, again_at, unanswerable, stuck, failure) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT (project, rules) DO UPDATE SET started_for = max(started_for, ?3), stamp = ?4, again_at = ?5, unanswerable = ?6, stuck = ?7, failure = ?8`,
  [project, SETTLE_RULES, readAt, stamp, isMissed ? null : againAt, unanswerable ? JSON.stringify([...unanswerable]) : null, rows.length ? JSON.stringify(rows) : null, end === "failed" ? why ?? null : null]);
}
