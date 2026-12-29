import { sameWork, type Crews, type Worker, type Work } from "./crews";
import { appOf } from "../../runtime/identity";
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

export function heldDestination(history: readonly Worker[]): Worker | undefined {
  const last = history.findLast(row => row.state !== "withdrawn" || (row.cloud?.profile && !row.cloud.superseded));
  if (last?.closing?.declined) return last;
  if (!last?.cloud?.profile) return;
  if (last.cloud.leaves?.why === "silent") return last;
  if (last.state === "withdrawn" && (!last.cloud.profile.source || last.sentAt !== undefined)) return last;
}

export function moveProblem(crews: Crews, work: Work & { host: RuntimeId }, profile?: { home: string; source?: string }) {
  if (!profile?.source) return;
  const source = crews.workers.find(row => row.id === profile.source && sameWork(row, work));
  const move = source?.moveToCloud;
  if (!move || (move.destination && (move.destination.host !== work.host || move.destination.home !== profile.home)))
    return "the requested move changed or was cancelled";
}
