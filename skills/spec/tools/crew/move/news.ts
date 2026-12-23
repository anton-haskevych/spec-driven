import type { Database } from "bun:sqlite";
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

export const MOVED = "Moved to the hub. Restart the other open sessions.";

export const newsOf = (brought: Brought): string[] => [MOVED, ...linesOf(brought)];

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

// Of every move there, once. Two of them can say the same.
export function hearNews(hub: Hub, commonDir: string): Result<string[]> {
  const query = (db: Database) => db.query<{ news: string }, [string]>("SELECT news FROM moves WHERE common_dir = ? AND news IS NOT NULL ORDER BY at, move").all(commonDir);
  const saved = read(hub, query);
  if (!saved.ok || !saved.value.length) return saved.ok ? { ok: true, value: [] } : saved;
  return change(hub, (db) => {
    const lines = query(db).flatMap(({ news }) => news.split("\n"));
    db.run("UPDATE moves SET news = NULL WHERE common_dir = ?", [commonDir]);
    return { ok: true, value: [...new Set(lines)], events: "bookkeeping" };
  });
}
