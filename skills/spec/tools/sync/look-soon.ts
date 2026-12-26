import { existsSync } from "node:fs";
import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";

const ENTRY = join(import.meta.dir, "look-main.ts");
const OLD_MS = 120_000;
const OLD_FOR_REOPENED_MS = 15_000;
// One start a minute is enough, also when it fails at once.
const HELD_MS = 60_000;

const AWAY_MS = 60 * 60_000;

// Nobody here has looked at the remote for so long that this computer probably slept.
export function wasAway(hub: Hub, project: string, now: number): boolean {
  const last = read(hub, (db) => db.query<{ at: number | null }, [string]>("SELECT max(coalesce(tried_at, 0), coalesce(record_at, 0)) AS at FROM synced WHERE project = ?").get(project)?.at);
  return last.ok && !!last.value && now - last.value > AWAY_MS;
}

// A session that only edits asks nobody. So its hook starts a look at the remote when the last one is old, in a process of
// its own, and the news of it comes at a later step. Undefined: nothing was started.
export function lookSoon(hub: Hub, project: string, now: number, isReopened = false, start: (mainDir: string) => Promise<unknown> | undefined = startLook): Promise<unknown> | undefined {
  const old = now - (isReopened ? OLD_FOR_REOPENED_MS : OLD_MS);
  const due = read(hub, (db) => {
    const state = db.query<{ remote: string | null; at: number; isBehind: number }, [string]>(`SELECT remote, max(coalesce(tried_at, 0), coalesce(record_at, 0)) AS at,
      main_tip IS NOT NULL AND docs_tip IS NOT main_tip AS isBehind FROM projects LEFT JOIN synced ON project = id WHERE id = ?`).get(project);
    if (!state?.remote || (state.at > old && !state.isBehind)) return undefined;
    return db.query<{ main: string }, [string]>("SELECT main_dir AS main FROM clones WHERE project = ?").all(project).find(({ main }) => existsSync(main))?.main;
  });
  if (!due.ok || due.value === undefined) return undefined;
  const turn = bookkeeping.takeLease(hub, `look ${project}`, crypto.randomUUID(), now, HELD_MS);
  return turn.ok && turn.value ? start(due.value) : undefined;
}

// A test must not leave processes behind.
export function startLook(mainDir: string, finish?: string): Promise<unknown> | undefined {
  if (process.env.NODE_ENV === "test") return undefined;
  const look = Bun.spawn([process.execPath, ENTRY, mainDir, ...finish ? [finish] : []], { cwd: import.meta.dir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  look.unref();
  return look.exited;
}
