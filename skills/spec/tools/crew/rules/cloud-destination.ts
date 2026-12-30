import { sameWork, type Crews, type Worker, type Work } from "./crews";
import { cloudRun } from "./cloud-run";
import { appOf, cloudId } from "../../runtime/identity";
import type { RuntimeId } from "../../runtime/sessions";

export interface CloudDestination {
  host: RuntimeId;
  home: string;
}

export function providerFor(by: string, requested: boolean, choices: readonly string[]): RuntimeId | "invalid" | undefined {
  if (!requested) return choices.length ? "invalid" : undefined;
  if (!by || new Set(choices).size > 1) return "invalid";
  const explicit = choices[0];
  switch (explicit) {
    case undefined: return appOf(by);
    case "claude": case "codex": return explicit;
  }
  return "invalid";
}

// One phase, in launch order. A move requested from a resumed row follows all attempts
// already there. A subsequent start consumes it unless that start was withdrawn.
export function latestOnPhase(history: readonly Worker[]): Worker | undefined {
  const last = history.findLastIndex(row => row.state !== "withdrawn");
  if (last < 0) return;
  return history.findLast(row => row.moveToCloud?.after !== undefined &&
    history.findLastIndex(other => other.id === row.moveToCloud?.after) >= last) ?? history[last];
}

// A missing receipt or timestamp alone cannot authorize another issue.
export function interruptedLaunch(worker: Worker): boolean {
  const { cloud, session, id } = worker;
  if (worker.state !== "withdrawn" || (cloud?.interrupted !== "sender" && cloud?.interrupted !== "workspace") || !cloud.profile?.home || !worker.run || !worker.sender) return false;
  if (cloud.superseded || cloud.leaves || cloud.waitingFor || cloud.session || cloud.turn || cloud.carried || cloud.question || cloud.stayed || cloud.returned?.length || cloud.lastNumber !== undefined) return false;
  if (worker.sentAt !== undefined || worker.knownInstructions || worker.thread || worker.turn || worker.message || worker.closing || worker.enteredAt !== undefined) return false;
  if (cloud.base && (!worker.branch || worker.launch?.head !== cloud.base || worker.claimedAt === undefined)) return false;
  return !!(cloud.filled || cloud.profile.source) && session === cloudId(id) && cloud.branch === cloudRun(worker, session)?.branch;
}

export function retryProblem(previous: Worker, next: Worker, reconciled?: string): string | undefined {
  const { cloud } = previous;
  if (!interruptedLaunch(previous)) return reconciled ? "the previous cloud launch changed" : undefined;
  if (next.cwd && ((previous.cwd && previous.cwd !== next.cwd) || (previous.branch && previous.branch !== next.branch)))
    return "the original cloud checkout changed";
  if (!sameWork(previous, next) || !next.cloud || next.run !== previous.run || next.host !== previous.host || next.cloud.profile?.home !== cloud?.profile?.home ||
    next.cloud.profile?.source !== cloud?.profile?.source || next.cloud.filled !== cloud?.filled) return "waiting for the original cloud destination";
  if (previous.id !== reconciled || previous.session === next.session) return "the interrupted cloud launch has not been reconciled";
}

export function retryCheckout(crews: Crews, worker: Worker) {
  const retry = worker.cloud?.retryOf;
  if (!retry) return;
  const previous = crews.workers.find(row => row.id === retry);
  return previous ? retryProblem(previous, worker, retry) : "the interrupted cloud worker is missing";
}

export function heldDestination(history: readonly Worker[]): Worker | undefined {
  const last = history.findLast(row => row.state !== "withdrawn" || (row.cloud?.profile && !row.cloud.superseded));
  if (last?.closing?.declined) return last;
  if (!last?.cloud?.profile) return;
  if (last.cloud.leaves?.why === "silent") return last;
  if (last.state === "withdrawn" && !interruptedLaunch(last)) return last;
}

export function moveProblem(crews: Crews, work: Work & { host: RuntimeId }, profile?: { home: string; source?: string }) {
  if (!profile?.source) return;
  const source = crews.workers.find(row => row.id === profile.source && sameWork(row, work));
  const move = source?.moveToCloud;
  if (!move || (move.destination && (move.destination.host !== work.host || move.destination.home !== profile.home)))
    return "the requested move changed or was cancelled";
}
