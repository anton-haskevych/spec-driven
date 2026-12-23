import type { LaunchTitle } from "../launch/title";
import type { LaunchedEntry } from "./run-state";
import type { Need } from "./rules/worker-need";

export function waitingLine({ title }: LaunchedEntry, reason: string): string {
  return "Waiting: " + title + " · " + reason + ". Only this work waits. Checked again on the next tick. Nothing to do.";
}

// What the overseer does about a worker that has not ended. A babysitter that ended its turn waits for CI.
export function needLines(entry: LaunchedEntry, title: LaunchTitle, need: Need): string[] {
  if (need.kind === "unknown") return [waitingLine(entry, need.text)];
  if (need.kind === "person") return [entry.id.startsWith("codex-") ? entry.title + " held · " + need.waitingFor
    : `Needs you: ${entry.title} · ${entry.id} waits on ${need.waitingFor} → claude attach ${entry.id}`];
  if (need.kind === "turn-ended" && title.sub !== "babysit") return [`Hand off now → SendMessage "${entry.title}" (${entry.id} ended its turn on text)`];
  return [];
}
