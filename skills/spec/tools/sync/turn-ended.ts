import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { change } from "../hub/change";
import { hubFile, hubFolder } from "../hub/files";
import { openHub, type Hub } from "../hub/open";
import { takeSending, type SenderStart } from "../record/sending-turn";
import { turnEnded } from "../sessions/phase-folders";
import { startSender } from "./start-sender";

// Between two steps of a turn that goes on for hours.
export const LONG_TURN_MS = 5 * 60_000;

// A hook must answer soon, and the next turn asks again.
const BUSY_MS = 500;

// For a hook: a turn of this session ended, so what is only in its folders should leave. Whoever sends does the work, in a
// process of its own. A session without a phase costs one look at the hub.
export function noteTurnEnd(session: string, { every = 0, now = Date.now(), host = hostname(), start = startSender }: { every?: number; now?: number; host?: string; start?: (start: SenderStart) => void } = {}): void {
  const folder = hubFolder();
  if (!existsSync(hubFile(folder, 1))) return;
  const opened = openHub(folder);
  if (!opened.ok) return;
  const hub = opened.value;
  try {
    hub.db.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
    if (!hub.db.query("SELECT 1 FROM claims WHERE session = ?1 UNION ALL SELECT 1 FROM phase_folders WHERE session = ?1").get(session)) return;
    for (const each of askToSend(hub, { session, host, now, every })) start(each);
  } finally {
    hub.close();
  }
}

interface Asking { session: string; host: string; now: number; every: number; isThere?: (path: string) => boolean }

// Notes it for each folder of the session. Answers with the senders to start, where nobody sends.
export function askToSend(hub: Hub, { session, host, now, every, isThere = existsSync }: Asking): SenderStart[] {
  const starts = change(hub, (db) => ({ ok: true, events: "bookkeeping", value: turnEnded(db, session, host, now, every).flatMap((project): SenderStart[] => {
    const clone = db.query<{ commonDir: string }, [string]>("SELECT common_dir AS commonDir FROM clones WHERE project = ?").all(project).find(({ commonDir }) => isThere(commonDir));
    const turn = clone && takeSending(db, project, now);
    return turn ? [{ project, commonDir: clone.commonDir, turn }] : [];
  }) }));
  return starts.ok ? starts.value : [];
}
