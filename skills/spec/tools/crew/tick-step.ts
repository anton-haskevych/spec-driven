import type { LaunchTitle } from "../launch/title";
import type { Agent } from "../sessions/agents";
import type { LaunchedEntry } from "./run-state";

export type IdAction = { kind: "wait" } | { kind: "attach"; waitingFor: string } | { kind: "hand-off" };

// For a worker that is still running. One whose job is done but was not closed still holds its claim. A babysitter that ended its turn may be waiting for CI, and an unknown state
// is never acted on.
export function nextAction(title: LaunchTitle, agent: Agent | undefined): IdAction {
  if (agent?.state !== "blocked" && agent?.state !== "done") return { kind: "wait" };
  if (agent.waitingFor) return { kind: "attach", waitingFor: agent.waitingFor };
  return title.sub === "babysit" ? { kind: "wait" } : { kind: "hand-off" };
}

export function actionLines(entry: LaunchedEntry, action: IdAction): string[] {
  if (action.kind === "attach" && entry.id.startsWith("codex-")) return [entry.title + " held · " + action.waitingFor];
  if (action.kind === "attach") return [`Needs you: ${entry.title} · ${entry.id} waits on ${action.waitingFor} → claude attach ${entry.id}`];
  if (action.kind === "hand-off") return [`Hand off now → SendMessage "${entry.title}" (${entry.id} ended its turn on text)`];
  return [];
}
