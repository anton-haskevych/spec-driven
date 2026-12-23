import type { Result } from "../../core/result";
import { change } from "../../hub/change";
import { read, type Hub } from "../../hub/open";
import { giveUpStep } from "../rules/worker-life";
import { resumeStep } from "../rules/takeover";
import { nameOf, type CrewRun, type Worker } from "../rules/crews";

// What a move has to say to the people of its clone. It is saved with the rows, because the process that moves a clone can
// die, or be a background tick that nobody reads. The next command somebody reads there tells it.

export interface Brought {
  unread: readonly string[];
  // They keep their places although nobody can tell whether they run.
  unseen: readonly Worker[];
  // They started work by themselves before, and don't now.
  paused: readonly CrewRun[];
}

export const newsOf = (brought: Brought): string[] => ["Moved to the hub. Restart the other open sessions.", ...linesOf(brought)];

// For somebody who works in another clone.
export const newsFrom = (folder: string, brought: Brought): string[] => [`The crews in ${folder} are in the hub now. Restart the sessions that are open there.`, ...linesOf(brought, folder)];

const linesOf = ({ unread, unseen, paused }: Brought, folder?: string) => [...paused.map((run) => goesOn(run, folder)), ...unseen.map((worker) => keepsPlace(worker, folder)), ...notUnderstood(unread)];

export const notUnderstood = (unread: readonly string[]): string[] => unread.length ? [`Not understood, and kept in spec-board/moved-to-hub: ${unread.join(", ")}.`] : [];

function goesOn(run: CrewRun, folder: string | undefined): string {
  const { spec } = run;
  return `Paused by the update, because its overseer wasn't open: ${crewName(run)}. ${folder === undefined ? "" : `In ${folder}: `}crew overseer${spec ? ` --spec ${spec}` : ""} says how to take it over. ${resumeStep(run)}.`;
}

export const crewName = ({ spec }: Pick<CrewRun, "spec">): string => spec ? `the crew on ${spec}` : "the crew of the whole board";

const keepsPlace = (worker: Worker, folder: string | undefined) =>
  `Nobody can tell whether the worker on ${nameOf(worker)} still runs${worker.session ? ` (session ${worker.session})` : ""}, so it keeps its place. ${giveUpStep(worker, folder)}.`;

const HERE = "common_dir = ? AND move = 'crew'";

// Everything is told once.
export function hearNews(hub: Hub, commonDir: string): Result<string[]> {
  const saved = read(hub, (db) => db.query<{ news: string | null }, [string]>(`SELECT news FROM moves WHERE ${HERE}`).get(commonDir)?.news);
  if (!saved.ok) return saved;
  const { value: news } = saved;
  return news ? change(hub, (db) => {
    const { changes } = db.run(`UPDATE moves SET news = NULL WHERE ${HERE} AND news = ?`, [commonDir, news]);
    return { ok: true, value: changes ? news.split("\n") : [], events: "bookkeeping" };
  }) : { ok: true, value: [] };
}
