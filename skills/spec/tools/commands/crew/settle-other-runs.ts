import { basename, dirname, join } from "node:path";
import { crewLock } from "../../claims/crew-lock";
import { listRunFiles, type RunFileStore } from "../../crew/deps";
import { adoptLostReplies } from "../../crew/lost-reply";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { whoseRun } from "../../crew/overseer";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import type { LiveSession } from "../../sessions/live";
import { withControl } from "../../crew/controller";
import { recoverRetirement, settleLaunches, type Pass, type SettledLaunches } from "./tick-settle";
import type { Report } from "./tick";

interface OtherRuns extends Omit<Pass, "control"> {
  sessions: readonly LiveSession[];
  own: string | undefined;
}

const NOTHING: SettledLaunches = { settled: [], releasedClaim: false, edits: new Map() };

// Runs of this repository that nobody oversees any more. A run with a live overseer is left to it, and so is one
// whose overseer cannot be judged.
export async function settleOtherRuns(pass: OtherRuns, report: Report): Promise<SettledLaunches> {
  const { root, deps, store } = pass;
  const runs = listRunFiles(root, deps.runner);
  if (!runs.ok) return NOTHING;
  const abandoned = runs.value.filter(run => {
    const text = basename(run.store.path) === basename(store.path) ? undefined : run.store.read();
    if (!text) return false;
    const { overseer, controllerMachine } = parseRunFile(text);
    return !!overseer && (!controllerMachine || controllerMachine === deps.machine?.host) && isGone(overseer, pass);
  });
  const all = { ...NOTHING, settled: [...NOTHING.settled] };
  for (const { store: other } of abandoned) {
    const { settled, releasedClaim, stopped } = await settleRun({ ...pass, store: { ...other, projectDir: root } }, report);
    all.settled.push(...settled);
    all.releasedClaim ||= releasedClaim;
    if (stopped) report.forYou.push("Waiting: " + basename(other.path) + " · " + stopped + ". The next tick tries again.");
  }
  return all;
}

// Codex Desktop can't say which of its sessions are gone, so only a Claude overseer is ever given up. Every host lists
// Claude's sessions, so a session of either app can tell.
function isGone(overseer: string, { sessions, own }: OtherRuns): boolean {
  const verdict = whoseRun(overseer, sessions, own);
  return (verdict.kind === "other" && verdict.otherApp ? whoseRun(overseer, sessions, undefined) : verdict).kind === "take-over";
}

// The same two locks that run's own tick takes, so an overseer that comes back never works beside this.
async function settleRun(pass: OtherRuns, report: Report): Promise<SettledLaunches> {
  const { store } = pass;
  const lock = crewLock(join(dirname(dirname(store.path)), "schedule-" + basename(store.path)));
  if (!lock) return NOTHING;
  try {
    const before = store.read();
    return before ? await withControl(store, before, NOTHING, () => settleHeld(pass, before, store, report)) : NOTHING;
  } finally { lock.release(); }
}

async function settleHeld(pass: OtherRuns, before: string, store: RunFileStore, report: Report): Promise<SettledLaunches> {
  const { deps, repository, codex, at } = pass;
  const text = recoverRetirement(store, repository, deps, before);
  if (!text) return NOTHING;
  await adoptLostReplies(store, deps, text, repository);
  const pending = pendingLaunches(store, text, deps, parseRunFile(text), at, codex);
  const ended = pending?.judged.filter(({ liveness }) => liveness.kind === "ended") ?? [];
  const token = controllerToken(text);
  return ended.length ? settleLaunches({ ...pass, control: current => controllerToken(current) === token }, ended, report) : NOTHING;
}
