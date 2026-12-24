import type { Result } from "../../core/result";
import type { Liveness } from "../../runtime/liveness";
import type { CrewRun } from "./crews";

// Who directs a crew. A crew has one overseer or none, and whether it is paused is a fact of its own that no takeover
// touches.

const refuse = (reason: string) => ({ ok: false, reason } as const);

// Whoever speaks for a crew asks this in the same change that saves it, so an overseer that was replaced does nothing more.
export function strangerRefusal(run: Pick<CrewRun, "state" | "overseer"> | undefined, by: string): string | undefined {
  if (!run) return "this crew doesn't exist";
  if (run.state === "finished") return "this crew is finished";
  if (run.overseer === by) return undefined;
  return run.overseer ? "another session took this crew over" : "this crew was handed off. Take it over first";
}

// Everything that starts work asks this.
export function startRefusal(run: CrewRun | undefined, by: string): string | undefined {
  return strangerRefusal(run, by) ?? (run?.state === "paused" ? "this crew is paused" : undefined);
}

export interface Takeover {
  by: string;
  // A person said so.
  asked: boolean;
  // Of the overseer it has now.
  overseer: Liveness;
  // That overseer started this session to go on with the crew.
  isNext?: boolean;
}

// Its workers, its limits and its pause stay as they are.
export function takeOver(run: CrewRun, { by, asked, overseer, isNext }: Takeover): Result<CrewRun> {
  if (run.state === "finished") return refuse("this crew is finished. Nothing is left to take over");
  if (run.overseer !== undefined && run.overseer !== by && !asked && !isNext && overseer.kind !== "ended")
    return refuse(`session ${run.overseer} directs this crew. It moves when the user asks for it`);
  return { ok: true, value: { ...run, overseer: by } };
}

// Counts whoever brings it. It only stops new work, and the person who asked may have said it to an overseer that was
// replaced a moment ago.
export function pause(run: CrewRun): Result<CrewRun> {
  return run.state === "finished" ? refuse("this crew is finished") : { ok: true, value: { ...run, state: "paused" } };
}

export function resumeCrew(run: CrewRun, by: string): Result<CrewRun> {
  const running: CrewRun = { ...run, state: "running" };
  const refused = startRefusal(run.state === "finished" ? run : running, by);
  return refused ? refuse(refused) : { ok: true, value: running };
}

// A pause ends only when the user says so, also after a takeover.
export const resumeStep = ({ spec }: Pick<CrewRun, "spec">): string => `When the user wants it to go on: crew resume${spec === undefined ? "" : ` --spec ${spec}`}`;

// Pauses, and leaves the crew to whoever takes it next.
export function handOff(run: CrewRun, by: string): Result<CrewRun> {
  if (run.overseer !== by) return refuse("another session directs this crew");
  const { overseer: _, ...rest } = run;
  return run.state === "finished" ? refuse("this crew is finished") : { ok: true, value: { ...rest, state: "paused" } };
}

export function finish(run: CrewRun, by: string, now: number): Result<CrewRun> {
  const refused = strangerRefusal(run, by);
  return refused ? refuse(refused) : { ok: true, value: { ...run, state: "finished", finishedAt: now } };
}
