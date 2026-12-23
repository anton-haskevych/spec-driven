import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import { openHub, read, type Hub } from "../hub/open";
import { projectHere } from "../workspaces/clone-hub";
import type { ChangePlanners } from "./next-group";
import type { Validate } from "./plan-writes";
import { saveChange, type Saved } from "./save-change";
import { takeSendingWhenLeft, type SenderStart } from "./sending-turn";
import { giveUp, unsentChanges, type SavedChange, type UnsentChange } from "./unsent";
import type { RecordPlan } from "./write";

export interface Planning {
  planners: ChangePlanners;
  validate: Validate;
}

// `send` starts who sends it. Absent: somebody does already.
export type SavedHere = Exclude<Saved, { kind: "saved" }> | (Omit<Extract<Saved, { kind: "saved" }>, "send"> & { send?: () => void | Promise<void> });

// What this computer changed on a project's board, as a command in one of its clones uses it.
export interface ChangesHere {
  // Planned on what people see now and saved.
  save(change: SavedChange, plan: RecordPlan, planning: Planning): SavedHere;
  // What the remote doesn't have yet, in order.
  waiting(): Result<readonly UnsentChange[]>;
  giveUp(id: number): void;
  // For whoever must not overtake these: waits until they left. Answers with those that stay.
  letLeave(these: (change: UnsentChange) => boolean): Promise<readonly UnsentChange[]>;
  // What was not kept of a session's changes. `tell`: the session reads it now, so nobody says it again.
  notKept(session: string | undefined, tell: boolean): string[];
}

export interface ChangesPlace {
  project: string;
  commonDir: string;
  // Opens the hub for one piece of work.
  on<T>(work: (hub: Hub) => Result<T>): Result<T>;
  start(start: SenderStart): void | Promise<void>;
  pause(ms: number): Promise<void>;
}

// The sender waits ten seconds between pushes, and one push takes a few.
const LEAVE_MS = 25_000;
const LOOK_AGAIN_MS = 200;
// A remote that didn't answer is asked again after this.
const SILENT_MS = 60_000;

export function changesAt({ project, commonDir, on, start, pause }: ChangesPlace): ChangesHere {
  const waiting = () => on((hub): Result<readonly UnsentChange[]> => unsentChanges(hub, project));
  return {
    waiting,
    save(change, plan, planning) {
      const saved = on((hub) => ({ ok: true, value: saveChange({ hub, project, commonDir, ...planning }, change, plan) }));
      if (!saved.ok) return { kind: "refused", reason: saved.reason };
      const { value } = saved;
      if (value.kind !== "saved") return value;
      const { send: turn, ...rest } = value;
      return { ...rest, ...(turn && { send: () => start({ project, commonDir, turn }) }) };
    },
    giveUp: (id) => void on((hub) => giveUp(hub, [{ id }])),
    async letLeave(these) {
      const turn = on((hub) => ({ ok: true, value: takeSendingWhenLeft(hub, project, Date.now()) }));
      if (turn.ok && turn.value) await start({ project, commonDir, turn: turn.value });
      const began = Date.now(), isSilent = () => {
        const silent = on((hub) => read(hub, (db) => db.query("SELECT 1 FROM synced WHERE project = ? AND problem IS NOT NULL AND tried_at > ?").get(project, began - SILENT_MS) !== null));
        return silent.ok && silent.value;
      };
      for (;;) {
        const now = waiting(), left = now.ok ? now.value.filter(these) : [];
        // One that waits for something on the board stays however long anybody looks.
        if (!left.some(({ held }) => !held) || Date.now() >= began + LEAVE_MS || isSilent()) return left;
        await pause(LOOK_AGAIN_MS);
      }
    },
    notKept(session, tell) {
      const found = on((hub) => {
        const news = read(hub, (db) => db.query<{ seq: number; text: string }, [string, string | null]>(`SELECT seq, text FROM events
          WHERE project = ? AND kind = 'change-dropped' AND to_session IS ? AND told_at IS NULL ORDER BY seq`).all(project, session ?? null));
        if (tell && news.ok && news.value.length) bookkeeping.markTold(hub, news.value.map(({ seq }) => seq), Date.now());
        return news;
      });
      return found.ok ? found.value.map(({ text }) => text) : [];
    },
  };
}

// Undefined: this clone has no origin, so it has no board.
export function changesHere(git: Git, start: ChangesPlace["start"]): ChangesHere | undefined {
  const here = projectHere(git);
  return here && changesAt({ ...here, start, pause: (ms) => Bun.sleep(ms), on(work) {
    const hub = openHub();
    if (!hub.ok) return hub;
    try {
      return work(hub.value);
    } finally {
      hub.value.close();
    }
  } });
}

// Empty for a clone without an origin.
export const waitingHere = (git: Git): Result<readonly UnsentChange[]> => changesHere(git, () => {})?.waiting() ?? { ok: true, value: [] };

// For whoever shows the board: a hub that can't be read hides nothing it could show.
export function unsentHere(git: Git): readonly UnsentChange[] {
  const waiting = waitingHere(git);
  return waiting.ok ? waiting.value : [];
}
