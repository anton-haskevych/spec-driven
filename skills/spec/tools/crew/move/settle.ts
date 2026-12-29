import { threadBeforeStart } from "./old-reservations";
import { describeLiveness, type Liveness } from "../../runtime/liveness";
import { clashWith, type Closing, type CrewRun, type Worker } from "../rules/crews";
import type { Need } from "../rules/worker-need";
import { freeSlots } from "../rules/slots";
import { ended, withdrawn } from "../rules/worker-life";
import type { OldWorker } from "./old-crews";

// Decides which of the old rows still hold a place, once their hosts were asked. No row is dropped, and none can break a
// limit of the tables.

export interface Judged {
  liveness: Liveness;
  // What was found in its folder, when it ended.
  closing?: Closing;
  // What it waits for, while it runs.
  need?: Need;
}

export function settled(old: readonly OldWorker[], judged: ReadonlyMap<string, Judged>, others: readonly Worker[], now: number): Worker[] {
  const said = ({ id }: Worker) => judged.get(id);
  const rows = old.map(({ worker, from }) => from === "history" ? worker : stillHere(worker, from, said(worker), now));
  // Who certainly runs gets its place first.
  const order = [...rows].sort((a, b) => Number(runs(said(b))) - Number(runs(said(a))));
  const placed = new Map<string, Worker>();
  for (const row of order) placed.set(row.id, inPlace(row, [...others, ...placed.values()], now));
  return rows.map(({ id }) => placed.get(id)!);
}

// A crew that was left behind would start workers again, so it waits until somebody resumes it.
export function settledRuns(old: readonly CrewRun[], others: readonly CrewRun[], directed: ReadonlySet<string>, now: number): CrewRun[] {
  return old.map((run) => {
    if (run.state === "finished") return run;
    const isFollowed = others.some(({ state, commonDir, spec }) => state !== "finished" && commonDir === run.commonDir && spec === run.spec);
    if (isFollowed) return { ...run, state: "finished", finishedAt: now };
    return directed.has(run.id) ? run : { ...run, state: "paused" };
  });
}

const runs = (judged: Judged | undefined) => judged?.liveness.kind === "running";

function stillHere(worker: Worker, from: "reservation" | "run note", judged: Judged | undefined, now: number): Worker {
  if (worker.state === "starting") return withdrawn(worker, "nothing was sent before the move to the hub", now);
  if (worker.state === "uncertain" && threadBeforeStart(worker.host) && worker.thread === undefined) return withdrawn(worker, "it was never sent", now);
  if (judged?.liveness.kind === "ended") return ended(worker, describeLiveness(judged.liveness), judged.closing ?? {}, now);
  if (from === "run note" && !runs(judged)) return ended(worker, "nobody saw it run when the crews moved to the hub", {}, now);
  return worker;
}

function inPlace(worker: Worker, others: readonly Worker[], now: number): Worker {
  if (worker.state !== "started" && worker.state !== "uncertain") return worker;
  const clash = clashWith({ workers: others }, worker);
  // It may run all the same, so nothing new starts in its folder.
  if (clash) return { ...ended(worker, clash, {}, now), ...(worker.session !== undefined && { astray: true as const }) };
  const slot = worker.kind === "execute" ? freeSlots({ workers: others })[0] : undefined;
  return slot === undefined ? worker : { ...worker, slot };
}
