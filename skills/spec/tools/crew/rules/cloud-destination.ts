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

export function refillProblem(provider: RuntimeId | undefined): string | undefined {
  switch (provider) {
    case undefined: case "claude": return;
    case "codex": return "Automatic refills in Codex Cloud aren't available yet. The existing crew limits are unchanged.";
  }
}

export function heldDestination(history: readonly Worker[]): Worker | undefined {
  const last = history.findLast(row => row.state !== "withdrawn" || row.cloud?.profile);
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
