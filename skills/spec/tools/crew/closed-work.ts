import type { Result } from "../core/result";
import { crewId } from "../runtime/crew-host";
import { attemptsWithoutProgress, TRIES } from "./attempts";
import type { UnlandedPhase } from "./landed-work";
import type { LaunchReleased, ReleasedLaunch } from "./launch-released";
import type { Pick } from "./pick";

// What the closed launches of a project say about starting a phase again. Every caller of the picker asks here.
export interface ClosedWork {
  // Set when they could not be read. Nothing can be said about any phase then.
  problem?: string;
  last(work: Pick): LaunchReleased | undefined;
  // Whoever worked in this folder last, babysitters included. Edits left there are theirs.
  lastIn(cwd: string): LaunchReleased | undefined;
  stopped(work: Pick): boolean;
  // Finished phases of ended workers whose commits are not on the shared branch.
  mergeBacks: readonly Pick[];
}

export const isLaunchOf = ({ target }: LaunchReleased, { spec, phase }: Pick) =>
  target.kind === "execute" && target.spec === spec && target.id === phase;

export function awaitsMergeBack(unlanded: readonly UnlandedPhase[], { spec, phase }: Pick): boolean {
  return unlanded.some(work => work.spec === spec && work.phase === phase
    && work.landed.kind === "unfinished" && work.landed.missing === "merge-back");
}

function newestFirst(released: readonly ReleasedLaunch[]): LaunchReleased[] {
  return released.flatMap(({ fact }) => fact ?? []).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function closedWork(released: Result<readonly ReleasedLaunch[]>, unlanded: readonly UnlandedPhase[]): ClosedWork {
  const facts = released.ok ? newestFirst(released.value) : [];
  const of = (work: Pick) => facts.filter(fact => isLaunchOf(fact, work));
  return {
    ...(!released.ok && { problem: released.reason }),
    last: work => of(work)[0],
    lastIn: cwd => facts.find(fact => fact.cwd === cwd),
    stopped: work => attemptsWithoutProgress(of(work)) >= TRIES,
    mergeBacks: unlanded.filter(work => awaitsMergeBack(unlanded, work) && of(work).length > 0).map(({ spec, phase }) => ({ spec, phase, mergeBack: true as const })),
  };
}

// The idle sessions of this phase's own ended workers in that folder. What they left is for the next worker of the phase.
export function endedWorkers(released: readonly ReleasedLaunch[], work: Pick, cwd: string): (sessionId: string) => boolean {
  const own = newestFirst(released).filter(fact => isLaunchOf(fact, work) && fact.cwd === cwd);
  return sessionId => own.some(({ source, session, backgroundId }) => sessionId === crewId({ source, id: session })
    || (!!backgroundId && sessionId.startsWith(backgroundId + "-")));
}
