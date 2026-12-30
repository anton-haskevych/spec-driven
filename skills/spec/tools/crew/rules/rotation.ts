import type { Result } from "../../core/result";
import type { Liveness } from "../../runtime/liveness";
import type { StartIdentity } from "../../runtime/worker-host";
import { isSession, type Crews, type CrewRun } from "./crews";
import type { StartFate } from "./start-fate";
import { changeRun } from "./starting";
import { strangerRefusal, takeOver, type Takeover } from "./takeover";

// A crew moves to a fresh chat: its overseer starts the next one, and that one takes the crew over. Until then the old one
// directs it.

export type Stage = "starting" | "started" | "cancelled" | "done";

// One field per column.
export interface Rotation {
  id: string;
  run: string;
  // The number in its title. No other rotation on that spec in that clone has it.
  n: number;
  byOverseer: string;
  title: string;
  stage: Stage;
  // The process that starts it.
  sender: string;
  // What finds the start again, saved before it was sent.
  start?: Omit<StartIdentity, "others">;
  session?: string;
  // Of a cancelled one.
  why?: string;
  madeAt: number;
}

const TIME_TO_TAKE_OVER_MS = 10 * 60_000;

const NEXT: Record<Stage, readonly Stage[]> = { starting: ["starting", "started", "cancelled"], started: ["started", "cancelled"], cancelled: [], done: [] };

const refuse = (reason: string) => ({ ok: false, reason } as const);

const isOpen = ({ stage }: Rotation) => stage === "starting" || stage === "started";
const isLate = ({ madeAt }: Rotation, now: number) => now - madeAt >= TIME_TO_TAKE_OVER_MS;

// An older version takes a crew over without closing the row, so the row alone says nothing.
export const counts = (rotation: Rotation, run: CrewRun | undefined): boolean =>
  isOpen(rotation) && run !== undefined && run.id === rotation.run && run.state !== "finished" && run.overseer === rotation.byOverseer;

export const openRotation = ({ rotations }: Pick<Crews, "rotations">, run: CrewRun): Rotation | undefined => rotations.find((each) => counts(each, run));

export const cancelled = (rotation: Rotation, why: string): Rotation => ({ ...rotation, stage: "cancelled", why });

export interface NewRotation extends Pick<Rotation, "id" | "run" | "sender"> {
  by: string;
  // How many sessions ran this crew so far.
  overseers: number;
  titled(n: number): string;
}

export function beginRotation(crews: Crews, { id, run: runId, by, sender, overseers, titled }: NewRotation, now: number): Result<Crews> {
  const run = crews.runs.find((each) => each.id === runId);
  const refused = strangerRefusal(run, by);
  if (refused || !run) return refuse(refused ?? "");
  if (openRotation(crews, run)) return { ok: true, value: crews };
  const sameName = new Set(crews.runs.filter(({ commonDir, spec }) => commonDir === run.commonDir && spec === run.spec).map((each) => each.id));
  const n = 1 + Math.max(overseers, ...crews.rotations.filter((each) => sameName.has(each.run)).map((each) => each.n));
  const closed = closeOpen(crews.rotations, runId);
  return { ok: true, value: { ...crews, rotations: [...closed, { id, run: runId, n, byOverseer: by, title: titled(n), stage: "starting", sender, madeAt: now }] } };
}

const closeOpen = (rotations: readonly Rotation[], run: string): Rotation[] =>
  rotations.map((each) => each.run === run && isOpen(each) ? cancelled(each, "somebody else took the crew over") : each);

// How a row changes while the new chat is on its way. Only a takeover makes it `done`.
export function changeRotation(crews: Crews, from: Rotation, to: Rotation): Result<Crews> {
  if (!NEXT[from.stage].includes(to.stage)) return refuse(`a rotation that is ${from.stage} can't become ${to.stage}`);
  const isSending = to.start !== undefined && from.start === undefined;
  if (isSending && !counts(from, crews.runs.find(({ id }) => id === from.run))) return refuse("somebody else took the crew over");
  return { ok: true, value: { ...crews, rotations: crews.rotations.map((each) => each.id === from.id ? to : each) } };
}

// Undefined: nobody can tell yet, and there is time left.
export function afterStartOf(rotation: Rotation, fate: StartFate, now: number): Rotation | undefined {
  switch (fate.kind) {
    case "confirmed": return { ...rotation, stage: "started", session: fate.start.id };
    case "denied": case "never": return cancelled(rotation, fate.reason);
    case "outstanding": case "unknown": return isLate(rotation, now) ? cancelled(rotation, `nobody can tell whether it started (${fate.reason})`) : undefined;
  }
}

export function afterLook(rotation: Rotation, seen: Liveness, now: number, stoppedAt?: string): Rotation | undefined {
  if (seen.kind === "ended") return cancelled(rotation, "it ended without taking the crew over");
  return isLate(rotation, now) ? cancelled(rotation, `it didn't take the crew over within 10 minutes${stoppedAt ? `. It stopped at ${stoppedAt}` : ""}`) : undefined;
}

// What a session is to a crew that moved, or tried to. Undefined: a chat like any other.
export interface Role { kind: "next" | "late"; rotation: Rotation }

export function roleOf(crews: Pick<Crews, "runs" | "rotations">, session: string): Role | undefined {
  const rotation = crews.rotations.findLast((each) => isSession(each, session));
  return rotation && roleIn(crews, rotation, session);
}

export function roleIn({ runs }: Pick<Crews, "runs">, rotation: Rotation, session: string): Role | undefined {
  const run = runs.find(({ id }) => id === rotation.run);
  if (rotation.stage === "done" || run?.overseer === session) return undefined;
  return { kind: counts(rotation, run) ? "next" : "late", rotation };
}

export const TOO_LATE = "this chat was started to run the crew next and came too late. Start nothing here and stop";

export interface CrewTakeover extends Omit<Takeover, "isNext"> {
  // The rotation that the caller's host said it was started for, when its row doesn't name a session yet.
  next?: string;
}

// The one way a crew changes its overseer. A rotation ends in the same change, so nobody can come of it later.
export function takeOverCrew(crews: Crews, runId: string, { next, ...takeover }: CrewTakeover, more: Partial<CrewRun> = {}): Result<Crews> {
  const { by } = takeover;
  const settled = crews.rotations.find(({ id, session }) => id === next && session === undefined);
  const role = roleOf(crews, by) ?? (settled && roleIn(crews, settled, by));
  if (role?.kind === "late") return refuse(TOO_LATE);
  const isNext = role?.rotation.run === runId;
  const before = crews.runs.find(({ id }) => id === runId)?.overseer;
  const taken = changeRun(crews, runId, (run) => {
    const changed = takeOver(run, { ...takeover, isNext });
    return changed.ok ? { ok: true, value: { ...changed.value, ...more } } : changed;
  });
  if (!taken.ok || before === by) return taken;
  const rotations = closeOpen(taken.value.rotations.map((each) => isNext && each.id === role?.rotation.id ? { ...each, stage: "done", session: by } : each), runId);
  return { ok: true, value: { ...taken.value, rotations } };
}
