import type { Result } from "../../core/result";
import { nameOf, occupies, type Crews, type CrewRun } from "./crews";

const refuse = (reason: string) => ({ ok: false, reason } as const);

// Each clone has one open crew for a spec and one for the whole board.
export function startCrew(crews: Crews, run: CrewRun): Result<Crews> {
  const here = crews.runs.filter(({ commonDir }) => commonDir === run.commonDir);
  const open = here.find(({ state, spec }) => state !== "finished" && spec === run.spec);
  if (open) return refuse(`this crew was started already${open.overseer ? ` by session ${open.overseer}` : ""}`);
  const busy = onTheBoardsCrew(crews, run);
  return busy ? refuse(busy) : { ok: true, value: { ...crews, runs: [...crews.runs, run] } };
}

// The crew of the whole board leaves a spec alone that has a crew of its own. What it started there before has to end first.
export function onTheBoardsCrew({ runs, workers }: Crews, { commonDir, spec }: Pick<CrewRun, "commonDir" | "spec">): string | undefined {
  if (spec === undefined) return undefined;
  const board = new Set(runs.filter((run) => run.commonDir === commonDir && run.spec === undefined).map(({ id }) => id));
  const busy = workers.find((worker) => occupies(worker) && worker.spec === spec && worker.run !== undefined && board.has(worker.run));
  return busy && `the board's crew has a worker on ${nameOf(busy)}. Pause that crew or wait until this worker ends, then start again`;
}

// Applies what may happen to one crew.
export function changeRun(crews: Crews, id: string, change: (run: CrewRun) => Result<CrewRun>): Result<Crews> {
  const run = crews.runs.find((each) => each.id === id);
  if (!run) return refuse("this crew doesn't exist");
  const changed = change(run);
  return changed.ok ? { ok: true, value: { ...crews, runs: crews.runs.map((each) => each.id === id ? changed.value : each) } } : changed;
}
