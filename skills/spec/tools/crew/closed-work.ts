import type { Result } from "../core/result";
import { rowKey } from "../core/row-key";
import { attemptsWithoutProgress, TRIES } from "./attempts";
import type { UnlandedPhase } from "./landed-work";
import type { Pick } from "./pick";
import { heldDestination, interruptedLaunch, latestOnPhase } from "./rules/cloud-destination";
import { neverArrived } from "./rules/cloud-arrivals";
import { isSession, occupies, sameWork, type Worker } from "./rules/crews";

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
  // Phases a crew's worker left unfinished. The crew goes on with them first.
  again: readonly Pick[];
  // The folder of a worker that a person told to stop. Nothing starts its phase again by itself.
  stoodDown(work: Pick): { cwd?: string; declined?: true } | undefined;
  // It goes on in Claude's cloud and nowhere else, because a person said so.
  movesToCloud(work: Pick): Moving | undefined;
}

export interface Moving {
  // Who was on it here.
  worker: Worker;
  notes: readonly string[];
  // Its start there was sent and came to nothing. Each new one could cost a session, so a person decides.
  isHeld: boolean;
}

export const workedOn = ({ kind, spec, target }: Worker, work: Pick) => kind === "execute" && spec === work.spec && target === work.phase;

export function awaitsMergeBack(unlanded: readonly UnlandedPhase[], { spec, phase }: Pick): boolean {
  return unlanded.some(work => work.spec === spec && work.phase === phase
    && work.landed.kind === "unfinished" && work.landed.missing === "merge-back");
}

// Whoever left without a look at what it made, or never started, says nothing about its phase.
function newestFirst(workers: readonly Worker[]): Worker[] {
  return workers.filter(({ state, closing }) => state === "ended" && closing && !closing.declined).toSorted((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0));
}

// Who was on each phase last. A start that came to nothing changes nothing about its phase.
function latestOnPhases(workers: readonly Worker[]): Worker[] {
  const phases = Map.groupBy(workers.filter(row => row.kind === "execute"), row => rowKey({ spec: row.spec, phase: row.target }));
  return [...phases.values()].map(latestOnPhase).filter(row => row !== undefined);
}

function moving(workers: readonly Worker[], worker: Worker | undefined): Moving | undefined {
  if (!worker?.moveToCloud || occupies(worker)) return undefined;
  const after = worker.moveToCloud.after ?? worker.id;
  const since = workers.slice(workers.findLastIndex(row => row.id === after) + 1);
  return { worker, notes: worker.moveToCloud.notes, isHeld: since.some((other) => sameWork(other, worker) && other.cloud && !other.cloud.superseded && !interruptedLaunch(other)) };
}

export function lastEnded(workers: readonly Worker[], work: Pick): Worker | undefined {
  return newestFirst(workers).find((worker) => workedOn(worker, work));
}

export function closedWork(workers: Result<readonly Worker[]>, unlanded: readonly UnlandedPhase[]): ClosedWork {
  const ended = workers.ok ? newestFirst(workers.value) : [];
  const on = (work: Pick) => ended.filter((worker) => workedOn(worker, work));
  const history = workers.ok ? workers.value : [];
  const latest = latestOnPhases(history);
  return {
    ...(!workers.ok && { problem: "the ended workers can't be read: " + workers.reason }),
    last: (work) => on(work)[0],
    lastIn: (cwd) => ended.find((worker) => worker.cwd === cwd),
    // A machine that never came up says nothing about the phase.
    stopped: (work) => attemptsWithoutProgress(on(work).filter((worker) => !neverArrived(worker)).map(({ closing }) => closing ?? {})) >= TRIES,
    mergeBacks: unlanded.filter((work) => awaitsMergeBack(unlanded, work) && on(work).length > 0).map(({ spec, phase }) => ({ spec, phase, mergeBack: true as const })),
    again: latest.filter(({ state, run, closing }) => state === "ended" && run !== undefined && !closing?.stoodDown).map(({ spec, target }) => ({ spec, phase: target })),
    movesToCloud: (work) => moving(workers.ok ? workers.value : [], latest.find((worker) => workedOn(worker, work))),
    stoodDown(work) {
      if (heldDestination(history.filter(row => workedOn(row, work)))) return { declined: true, cwd: on(work)[0]?.cwd };
      return latest.find(worker => worker.closing?.stoodDown && workedOn(worker, work));
    },
  };
}

// The idle sessions of this phase's own ended workers in that folder. What they left is for the next worker of the phase.
export function endedWorkers(workers: Result<readonly Worker[]>, work: Pick, cwd: string): (sessionId: string) => boolean {
  const own = workers.ok ? newestFirst(workers.value).filter((worker) => workedOn(worker, work) && worker.cwd === cwd) : [];
  return (sessionId) => own.some((worker) => isSession(worker, sessionId));
}
