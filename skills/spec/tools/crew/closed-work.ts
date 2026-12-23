import type { Result } from "../core/result";
import { attemptsWithoutProgress, TRIES } from "./attempts";
import type { UnlandedPhase } from "./landed-work";
import type { Pick } from "./pick";
import { isSession, type Worker } from "./rules/crews";

// What the ended workers of a project say about starting a phase again. Every caller of the picker asks here.
export interface ClosedWork {
  // Set when they could not be read. Nothing can be said about any phase then.
  problem?: string;
  last(work: Pick): Worker | undefined;
  // Whoever worked in this folder last, babysitters included. Edits left there are theirs.
  lastIn(cwd: string): Worker | undefined;
  stopped(work: Pick): boolean;
  // Finished phases of ended workers whose commits are not on the shared branch.
  mergeBacks: readonly Pick[];
}

export const workedOn = ({ kind, spec, target }: Worker, work: Pick) => kind === "execute" && spec === work.spec && target === work.phase;

export function awaitsMergeBack(unlanded: readonly UnlandedPhase[], { spec, phase }: Pick): boolean {
  return unlanded.some(work => work.spec === spec && work.phase === phase
    && work.landed.kind === "unfinished" && work.landed.missing === "merge-back");
}

// Whoever left without a look at what it made, or never started, says nothing about its phase.
function newestFirst(workers: readonly Worker[]): Worker[] {
  return workers.filter(({ state, closing }) => state === "ended" && closing).toSorted((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0));
}

export function lastEnded(workers: readonly Worker[], work: Pick): Worker | undefined {
  return newestFirst(workers).find((worker) => workedOn(worker, work));
}

export function closedWork(workers: Result<readonly Worker[]>, unlanded: readonly UnlandedPhase[]): ClosedWork {
  const ended = workers.ok ? newestFirst(workers.value) : [];
  const on = (work: Pick) => ended.filter((worker) => workedOn(worker, work));
  return {
    ...(!workers.ok && { problem: "the ended workers can't be read: " + workers.reason }),
    last: (work) => on(work)[0],
    lastIn: (cwd) => ended.find((worker) => worker.cwd === cwd),
    stopped: (work) => attemptsWithoutProgress(on(work).map(({ closing }) => closing ?? {})) >= TRIES,
    mergeBacks: unlanded.filter((work) => awaitsMergeBack(unlanded, work) && on(work).length > 0).map(({ spec, phase }) => ({ spec, phase, mergeBack: true as const })),
  };
}

// The idle sessions of this phase's own ended workers in that folder. What they left is for the next worker of the phase.
export function endedWorkers(workers: Result<readonly Worker[]>, work: Pick, cwd: string): (sessionId: string) => boolean {
  const own = workers.ok ? newestFirst(workers.value).filter((worker) => workedOn(worker, work) && worker.cwd === cwd) : [];
  return (sessionId) => own.some((worker) => isSession(worker, sessionId));
}
