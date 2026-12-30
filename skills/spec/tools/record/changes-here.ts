import { existsSync } from "node:fs";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { bookkeeping, change } from "../hub/change";
import { inHub, read, type Hub } from "../hub/open";
import { droppedOf, droppedOfClosed } from "../sessions/dropped-changes";
import { listenerIn } from "../sessions/listeners";
import type { OpenSessions } from "../sessions/open-sessions";
import { projectHere } from "../workspaces/clone-hub";
import { displacedChanges, markShown, settle, type DisplacedChange } from "./displaced";
import type { ChangePlanners } from "./next-group";
import type { Validate } from "./plan-writes";
import { saveChange, saveOnce, type Saved, type SavedOnce } from "./save-change";
import { takeSendingWhenLeft, type SenderStart } from "./sending-turn";
import { giveUp, unsentChanges, type SavedChange, type Saving, type UnsentChange } from "./unsent";
import type { RecordPlan } from "./write";

export interface Planning {
  planners: ChangePlanners;
  validate: Validate;
}

// `send` starts who sends it. Absent: somebody does already.
export type SavedHere = Exclude<Saved, { kind: "saved" }> | (Omit<Extract<Saved, { kind: "saved" }>, "send" | "others"> & { send?: () => void | Promise<void> });

export type SavedOnceHere = SavedHere | Exclude<SavedOnce, Saved>;

// What this computer changed on a project's board, as a command in one of its clones uses it.
export interface ChangesHere {
  // Planned on what people see now and saved.
  save(change: SavedChange, plan: RecordPlan, planning: Planning, saving?: Saving): SavedHere;
  // The same for a change with a marker of its own, which must not happen twice. `seenOn`: the board without it.
  saveOnce(change: SavedChange, plan: RecordPlan, planning: Planning, saving: Saving & { marker: string }, seenOn: string): SavedOnceHere;
  // What the remote doesn't have yet, in order.
  waiting(): Result<readonly UnsentChange[]>;
  replacements(spec?: string): string[];
  giveUp(id: number): void;
  // What the board had no place for and is kept here whole.
  displaced(): Result<readonly DisplacedChange[]>;
  // That session has read all of these.
  markShown(ids: readonly number[], session: string): void;
  settle(ids: readonly number[]): void;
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
  // Whether that clone still exists.
  isThere(commonDir: string): boolean;
}

// The sender waits ten seconds between pushes, and one push takes a few.
const LEAVE_MS = 25_000;
const LOOK_AGAIN_MS = 200;
// A remote that didn't answer is asked again after this.
const SILENT_MS = 60_000;

function takeReplacements(on: ChangesPlace["on"], project: string, spec?: string) {
  const result = on(hub => change(hub, db => {
    const rows = db.query<{ seq: number; text: string }, [string, string | null]>(
      "SELECT seq, text FROM events WHERE project = ?1 AND kind = 'card-replaced' AND told_at IS NULL AND (?2 IS NULL OR spec = ?2) ORDER BY seq LIMIT 50"
    ).all(project, spec ?? null);
    for (const { seq } of rows) db.run("UPDATE events SET told_at = ? WHERE seq = ?", [Date.now(), seq]);
    return { ok: true, value: rows.map(row => row.text), events: "bookkeeping" };
  }));
  return result.ok ? result.value : [];
}

function changeReads(project: string, on: ChangesPlace["on"]) {
  return {
    waiting: () => on((hub): Result<readonly UnsentChange[]> => unsentChanges(hub, project)),
    displaced: () => on((hub): Result<readonly DisplacedChange[]> => displacedChanges(hub, project)),
  };
}

export function changesToRead(git: Git) {
  const here = projectHere(git);
  return here && changeReads(here.project, inHub);
}

export function changesAt({ project, commonDir, on, start, pause, isThere }: ChangesPlace): ChangesHere {
  const { waiting, displaced } = changeReads(project, on);
  const saveWith = <T>(save: (hub: Hub) => T): T | { kind: "refused"; reason: string } => {
    const saved = on((hub) => ({ ok: true, value: save(hub) }));
    return saved.ok ? saved.value : { kind: "refused", reason: saved.reason };
  };
  function started(value: Extract<Saved, { kind: "saved" }>): SavedHere {
    const { send: turn, others, ...rest } = value;
    // Whoever still sends here can be of a version that was just stopped, so somebody waits for its turn.
    const starts: SenderStart[] = [...turn ? [{ project, commonDir, turn }] : others ? [{ project, commonDir }] : [],
      ...(others ?? []).flatMap((each) => each.commonDirs.filter(isThere).slice(0, 1).map((there) => ({ project: each.project, commonDir: there })))];
    return { ...rest, ...(starts.length && { send: async () => { for (const each of starts) await start(each); } }) };
  }
  return {
    waiting, displaced,
    replacements: spec => takeReplacements(on, project, spec),
    save(change, plan, planning, saving) {
      const saved = saveWith((hub) => saveChange({ hub, project, commonDir, ...planning }, { ...change, ...saving }, plan));
      return saved.kind === "saved" ? started(saved) : saved;
    },
    saveOnce(change, plan, planning, saving, seenOn) {
      const saved = saveWith((hub) => saveOnce({ hub, project, commonDir, ...planning }, { ...change, ...saving }, seenOn, plan));
      return saved.kind === "saved" ? started(saved) : saved;
    },
    giveUp: (id) => void on((hub) => giveUp(hub, [{ id }])),
    markShown: (ids, session) => void on((hub) => ids.length ? markShown(hub, ids, session) : { ok: true, value: undefined }),
    settle: (ids) => void on((hub) => ids.length ? settle(hub, ids) : { ok: true, value: undefined }),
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
        if (!left.some(({ held, deniedAt }) => !held && !deniedAt) || Date.now() >= began + LEAVE_MS || isSilent()) return left;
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
  return here && changesAt({ ...here, start, pause: (ms) => Bun.sleep(ms), on: inHub, isThere: existsSync });
}

// Empty for a clone without an origin.
export const waitingHere = (git: Git): Result<readonly UnsentChange[]> => changesToRead(git)?.waiting() ?? { ok: true, value: [] };

// For whoever shows the board: a hub that can't be read hides nothing it could show.
export function unsentHere(git: Git): readonly UnsentChange[] {
  const waiting = waitingHere(git);
  return waiting.ok ? waiting.value : [];
}
