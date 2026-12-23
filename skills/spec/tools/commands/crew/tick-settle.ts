import { changeIfUnchanged } from "../../claims/atomic-file";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { currentReadings } from "../../crew/held-work";
import { unlandedReason } from "../../crew/landed-work";
import { closedWork } from "../../crew/closed-work";
import { closedLaunches, readClosedLaunches } from "../../crew/gather-liveness";
import { rowLiveness } from "../../crew/holds";
import { readReservations } from "../../crew/machine-participants";
import { workerLiveness } from "../../crew/release-worker";
import { reservationOf } from "../../crew/reservations-document";
import { interruptedRetirement } from "../../crew/retirement";
import { parseRunFile, type LaunchedEntry } from "../../crew/run-state";
import { settleLaunch, type RunLaunch, type SettleContext, type Settled } from "../../crew/settle-launch";
import { needLines, waitingLine } from "../../crew/tick-step";
import { needOf } from "../../crew/rules/worker-need";
import type { CodexReading } from "../../crew/worker-facts";
import { parseLaunchTitle } from "../../launch/title";
import { describeLiveness } from "../../runtime/liveness";
import { ownSessionId } from "../../sessions/own";
import { uncommittedCount } from "../../trees/uncommitted";
import type { Report, TickPorts, TickWorld } from "./tick";

// Which text of a run this session may write: its own run, or the delegated pass it was given.
export function ownControl(deps: CrewDeps) {
  return (text: string) => deps.pass ? deps.pass.authorized(text)
    : !deps.machine?.automatic || parseRunFile(text).overseer === ownSessionId(deps.env);
}

export function recoverRetirement(store: RunFileStore, repository: string, deps: CrewDeps, text: string): string | undefined {
  if (!deps.machine?.automatic) return text;
  const workers = readReservations(repository);
  if (!workers) return;
  const next = interruptedRetirement(text, workers);
  return next === text || changeIfUnchanged(store.path, text, next) ? next : undefined;
}

export interface Pass {
  store: RunFileStore;
  repository: string;
  deps: CrewDeps;
  world: TickWorld;
  root: string;
  ports: Pick<TickPorts, "stop" | "lastWords">;
  codex: readonly CodexReading[];
  at: string;
  control(text: string): boolean;
}

export interface SettledLaunches {
  settled: LaunchedEntry[];
  releasedClaim: boolean;
  edits: Map<string, string>;
  // Nothing more could be saved to this run file.
  stopped?: string;
}

// Each launch on its own. One that cannot be closed adds one line and the rest go on.
export async function settleLaunches(pass: Pass, launches: readonly RunLaunch[], report: Report): Promise<SettledLaunches> {
  const { repository } = pass;
  const ctx: SettleContext = { ...pass, released: closedLaunches(repository) };
  const result: SettledLaunches = { settled: [], releasedClaim: false, edits: new Map() };
  for (const launch of launches) {
    const { entry, liveness, reading } = launch;
    const title = parseLaunchTitle(entry.title);
    if (!title) continue;
    if (liveness.kind !== "ended") {
      report.forYou.push(...needLines(entry, title, needOf({ ...reading, liveness })));
      continue;
    }
    const outcome = await settleLaunch(ctx, launch);
    if (outcome.kind === "stop") {
      result.stopped = entry.title + ": " + outcome.reason;
      break;
    }
    if (outcome.kind === "edit") result.edits.set(outcome.edit.name, outcome.edit.fingerprint);
    if (outcome.kind === "waiting") report.forYou.push(waitingLine(entry, outcome.reason));
    if (outcome.kind !== "settled") continue;
    result.settled.push(entry);
    result.releasedClaim ||= outcome.releasedClaim;
    report.done.push(await settledLine(pass, launch, outcome, await stopJob(pass, launch)));
  }
  return result;
}

// A short id can be used again, so its title and folder have to match as well.
const isItsJob = ({ entry, worker, reading: { title, cwd } }: RunLaunch) => title === entry.title && (!worker || cwd === reservationOf(worker).cwd);

// Only the job of this very launch is stopped, and only while it is still ended. A Codex worker that ended has nothing
// left to stop and stays in its history.
async function stopJob(pass: Pass, launch: RunLaunch): Promise<string | undefined> {
  const { deps, repository, codex, ports } = pass;
  const { entry, worker } = launch;
  if (entry.id.startsWith("codex-") || !isItsJob(launch)) return;
  const liveness = worker ? workerLiveness(deps, { worker, at: entry.at, codex }) : rowLiveness(entry, currentReadings(deps, repository, codex), []);
  const stopped = liveness.kind === "ended" ? await ports.stop(entry) : undefined;
  return stopped && !stopped.ok ? "its session is still listed (" + stopped.reason + ")" : undefined;
}

async function settledLine(pass: Pass, launch: RunLaunch, { landed, again, stoodDown }: Extract<Settled, { kind: "settled" }>, listed: string | undefined): Promise<string> {
  const { entry, worker, liveness } = launch;
  const title = parseLaunchTitle(entry.title)!;
  const stopped = again && closedWork(readClosedLaunches(pass.repository), []).stopped({ spec: title.spec, phase: title.phase ?? "" });
  const state = landed.kind === "landed" ? "all work on origin"
    : again && landed.kind === "unfinished" && landed.missing === "merge-back" ? "its commits have not reached the shared branch. The next worker runs merge-back"
    : landed.kind === "unfinished" && landed.missing === "merge-back" || landed.kind === "unknown" ? unlandedReason(title.spec, landed)
      : title.sub === "babysit" ? "its PR is not delivered yet. The PR moment offers it again" : progress(pass.world, title.spec, title.phase ?? "");
  const folder = worker && reservationOf(worker).cwd;
  const edits = folder ? uncommittedCount(folder, pass.deps.runner) : 0;
  const left = edits ? edits + (edits === 1 ? " file" : " files") + " with unsaved edits in " + folder : undefined;
  const session = isItsJob(launch) ? launch.reading.sessionId : undefined;
  const told = stoodDown ? "told to stop before it claimed the phase, so it is not offered again. To start it: crew launch execute " + title.spec + " " + title.phase : undefined;
  const words = session && (await pass.ports.lastWords?.(entry))?.trim().replace(/\s+/g, " ");
  const parts = [(again && !stopped ? "Ready again: " : "Settled: ") + entry.title, "worker " + describeLiveness(liveness), state.replace(/\.$/, ""), told, left, listed].filter(Boolean);
  return parts.join(" · ") + "." + (words ? " Last words: " + words : "");
}

function progress({ phaseTasks }: TickWorld, spec: string, phase: string): string {
  const tasks = phaseTasks?.(spec, phase);
  return tasks?.length ? tasks.filter(task => task.done).length + " of " + tasks.length + " tasks done" : "tasks still open";
}
