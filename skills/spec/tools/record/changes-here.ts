import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import { inHub, read, type Hub } from "../hub/open";
import { droppedOf, droppedOfClosed } from "../sessions/dropped-changes";
import { listenerIn } from "../sessions/listeners";
import type { OpenSessions } from "../sessions/open-sessions";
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
  // What was not kept of a session's changes, and of those whose session is closed. `tell`: the session reads it now, so
  // nobody says it again. One that follows a spec hears its own from its hook as well, because a helper of it can be the
  // one that reads this.
  notKept(session: string | undefined, open: OpenSessions, tell: boolean): string[];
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
    notKept(session, open, tell) {
      const found = on((hub) => {
        const dropped = read(hub, (db) => ({ own: droppedOf(db, project, session), closed: droppedOfClosed(db, project, session, open, Date.now()),
          hasHook: session !== undefined && listenerIn(db, session) !== undefined }));
        if (!dropped.ok) return dropped;
        const { own, closed, hasHook } = dropped.value, told = [...hasHook ? [] : own, ...closed];
        if (tell && told.length) bookkeeping.markTold(hub, told.map(({ seq }) => seq), Date.now());
        return { ok: true, value: [...own, ...closed] };
      });
      return found.ok ? found.value.map(({ text }) => text) : [];
    },
  };
}

// Undefined: this clone has no origin, so it has no board.
export function changesHere(git: Git, start: ChangesPlace["start"]): ChangesHere | undefined {
  const here = projectHere(git);
  return here && changesAt({ ...here, start, pause: (ms) => Bun.sleep(ms), on: inHub });
}

// Empty for a clone without an origin.
export const waitingHere = (git: Git): Result<readonly UnsentChange[]> => changesHere(git, () => {})?.waiting() ?? { ok: true, value: [] };

// For whoever shows the board: a hub that can't be read hides nothing it could show.
export function unsentHere(git: Git): readonly UnsentChange[] {
  const waiting = waitingHere(git);
  return waiting.ok ? waiting.value : [];
}
