import type { Database } from "bun:sqlite";
import { clock, stamp } from "../board/cells";
import { change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { SETTLE_RULES } from "./settle-ending";
import { isNews, isPutOff, type Stop, type StuckSpec } from "./stuck-specs-rules";

// What `judged_projects.stuck` remembers of a project. The settle is a process that nobody reads, so it waits here for somebody.

const WORDS: Record<Stop["why"], string> = {
  "GitHub was silent": "GitHub didn't answer in time",
  "too slow": "Git took too long",
  unreadable: "Git couldn't read the history",
  refused: "the board refused the change",
};
const MOST_NAMES = 5;

export function stuckIn(db: Database, project: string): StuckSpec[] {
  const row = db.query<{ stuck: string | null }, [string, number]>("SELECT stuck FROM judged_projects WHERE project = ? AND rules = ?").get(project, SETTLE_RULES);
  return row?.stuck ? JSON.parse(row.stuck) as StuckSpec[] : [];
}

// Git isn't asked about these now.
export function putOffSpecs(hub: Hub, project: string, now: number): ReadonlySet<string> {
  const rows = read(hub, (db) => stuckIn(db, project));
  return new Set(rows.ok ? rows.value.filter((row) => isPutOff(row, now)).map(({ spec }) => spec) : []);
}

// What no person here heard yet, once. Not to a crew's worker. While the board can't be read at all, that is what people hear.
export function hearStuck(hub: Hub, project: string, now: number): string[] {
  const due = (db: Database) => db.query("SELECT 1 FROM synced WHERE project = ? AND problem IS NOT NULL").get(project) ? [] : stuckIn(db, project).filter((row) => isNews(row, now));
  const waiting = read(hub, due);
  if (!waiting.ok || !waiting.value.length) return [];
  const heard = change(hub, (db) => {
    const news = due(db), isTold = new Set(news.map(({ spec }) => spec));
    const rows = stuckIn(db, project).map((row) => isTold.has(row.spec) ? { ...row, told: [...row.told, row.why] } : row);
    if (news.length) db.run("UPDATE judged_projects SET stuck = ? WHERE project = ? AND rules = ?", [JSON.stringify(rows), project, SETTLE_RULES]);
    return { ok: true, value: news, events: "bookkeeping" };
  });
  return heard.ok ? stuckNews(heard.value, now) : [];
}

function stuckNews(rows: readonly StuckSpec[], now: number): string[] {
  return [...Map.groupBy(rows, ({ why }) => why)].map(([why, those]) => {
    const names = those.slice(0, MOST_NAMES).map(({ spec }) => spec), more = those.length - names.length;
    const last = more > 0 ? `${more} more` : names.length > 1 ? names.pop() : undefined;
    const next = new Date(Math.min(...those.map((row) => row.next))), isToday = next.toDateString() === new Date(now).toDateString();
    return `Couldn't check whether ${names.join(", ")}${last === undefined ? "" : ` and ${last}`} shipped: ${WORDS[why]}. Trying again at ${isToday ? clock(next) : stamp(next)}. Nothing for you to do.`;
  });
}
