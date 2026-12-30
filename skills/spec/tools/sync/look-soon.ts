import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { foldersWait } from "../workspaces/folder-store";
import { leftDue } from "./rules";

const ENTRY = join(import.meta.dir, "look-main.ts");
const OLD_MS = 120_000;
// For whoever looks at the board now, or comes back to a session.
export const OLD_FOR_A_READER_MS = 15_000;
// One start a minute is enough, also when it fails at once.
const HELD_MS = 60_000;
// A look asks nobody when somebody else did so just before it.
const JUST_BEFORE_MS = 15_000;

const AWAY_MS = 60 * 60_000;

const LAST_LOOK = "max(coalesce(tried_at, 0), coalesce(record_at, 0))";
const leaseOf = (project: string) => `look ${project}`;

// Starts a process that looks. Answers with its end. Undefined: nothing was started.
export type StartLook = (mainDir: string, does?: LookDoes) => Promise<unknown> | undefined;
// `settle`: it puts what GitHub decided about the PRs onto the board, and doesn't look. `finish`: this spec is done, and that
// goes onto the board as well.
// `bring`: it fetches what others left, with these branches. `folders`: it only reads the folders whose turn has come.
export type LookDoes = { settle: true } | { finish: string } | { bring: readonly string[] } | { folders: true };

// Nobody here has looked at the remote for so long that this computer probably slept.
export function wasAway(hub: Hub, project: string, now: number): boolean {
  const last = read(hub, (db) => lastLook(db, project));
  return last.ok && last.value > 0 && now - last.value > AWAY_MS;
}

const lastLook = (db: Database, project: string): number =>
  db.query<{ at: number }, [string]>(`SELECT ${LAST_LOOK} AS at FROM synced WHERE project = ?`).get(project)?.at ?? 0;

// The last look began and never noted how it went. It was stopped, or it can't start here. Nothing in the hub says so
// otherwise, and commands would go on with facts that nobody renews.
export function lookDied(db: Database, project: string, now: number): boolean {
  const until = db.query<{ until: number }, [string]>("SELECT until FROM leases WHERE name = ?").get(leaseOf(project))?.until ?? 0;
  return until > 0 && until <= now && lastLook(db, project) < until - HELD_MS - JUST_BEFORE_MS;
}

// A session that works or shows something asks nobody. So a look at the remote starts when the last one is old, in a process
// of its own, and the news of it comes at a later step. `commonDir`: the clone that asks. Commits arrive only in the one that looks.
// `folders`: a folder that waits for its turn is reason enough.
export function lookSoon(hub: Hub, { project, commonDir }: { project: string; commonDir?: string }, now: number, { olderThan = OLD_MS, folders = false, start = startLook }: { olderThan?: number; folders?: boolean; start?: StartLook } = {}): Promise<unknown> | undefined {
  const old = now - olderThan;
  const due = read(hub, (db) => {
    const state = db.query<{ remote: string | null; at: number; left: number; problem: string | null; isBehind: number }, [string]>(`SELECT remote, ${LAST_LOOK} AS at, coalesce(left_at, 0) AS left, problem,
      main_tip IS NOT NULL AND docs_tip IS NOT main_tip AS isBehind FROM projects LEFT JOIN synced ON project = id WHERE id = ?`).get(project);
    if (!state?.remote) return undefined;
    const isYoung = state.at > old && !state.isBehind && !leftDue({ left: state.left, problem: state.problem ?? undefined }, now, olderThan);
    if (isYoung) return undefined;
    return db.query<{ main: string }, [string, string | null]>("SELECT main_dir AS main FROM clones WHERE project = ?1 ORDER BY common_dir IS ?2 DESC").all(project, commonDir ?? null).find(({ main }) => existsSync(main))?.main;
  });
  const isOurs = due.ok && due.value !== undefined && takesTurn(hub, leaseOf(project), now);
  // It reads the folders too, but only those of the clone that looks.
  if (isOurs) return start(due.value!);
  return folders && commonDir !== undefined ? readFoldersSoon(hub, commonDir, now, start) : undefined;
}

// Whoever waits for an answer reads no folder whose turn has come, and a crew's phase can wait for one. So this is its own
// turn: a look at the remote is one for the project and reads the folders of a single clone.
export function readFoldersSoon(hub: Hub, commonDir: string, now: number, start: StartLook = startLook): Promise<unknown> | undefined {
  const main = read(hub, (db) => foldersWait(db, commonDir, now) ? db.query<{ main: string }, [string]>("SELECT main_dir AS main FROM clones WHERE common_dir = ?").get(commonDir)?.main : undefined);
  return main.ok && main.value !== undefined && existsSync(main.value) && takesTurn(hub, `read folders ${commonDir}`, now) ? start(main.value, { folders: true }) : undefined;
}

function takesTurn(hub: Hub, name: string, now: number): boolean {
  const turn = bookkeeping.takeLease(hub, name, crypto.randomUUID(), now, HELD_MS);
  return turn.ok && turn.value !== undefined;
}

// A test must not leave processes behind.
export const startLook: StartLook = (mainDir, does) => {
  if (process.env.NODE_ENV === "test") return undefined;
  const words = does === undefined ? [] : "settle" in does ? ["--settle"] : "folders" in does ? ["--folders"] : "bring" in does ? ["--bring", ...does.bring] : ["--finish", does.finish];
  const look = Bun.spawn([process.execPath, ENTRY, mainDir, ...words], { cwd: import.meta.dir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  look.unref();
  return look.exited;
};
