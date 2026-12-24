import { occupies, type CrewRun, type Worker } from "./crews";
import { leftMark } from "./heard";

interface Crew {
  state: CrewRun["state"];
  // Its workers when it chose what to start, and as they are now.
  before: readonly Worker[];
  now: readonly Worker[];
  // For a slot, or it was told to start nothing.
  waits: boolean;
}

// Nobody is out and nothing starts by itself, so the next step is the overseer's. Named by the worker that left last,
// because what holds the work can change without anybody moving.
export function standstillMark({ state, before, now, waits }: Crew): string | undefined {
  if (state !== "running" || waits || [...before, ...now].some(occupies)) return undefined;
  const last = now.toSorted((a, b) => (a.leftAt ?? 0) - (b.leftAt ?? 0)).at(-1);
  // A start that fails is tried again and again. That is one standstill.
  return last && (last.state === "withdrawn" ? last.title : leftMark(last));
}
