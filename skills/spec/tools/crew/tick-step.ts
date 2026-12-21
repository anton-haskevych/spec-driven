import type { LaunchTitle } from "../launch/title";
import { endedJob, type Agent } from "../sessions/agents";
import type { CloseOut } from "./close-out";
import type { LaunchedEntry } from "./run-state";

export type IdAction = { kind: "wait" } | { kind: "close-out" } | { kind: "attach"; waitingFor: string } | { kind: "hand-off" };

export interface CloseOutOutcome {
  remove: boolean;
  lines: string[];
  log?: string;
  relaunch?: { spec: string; phase: string };
}

// The roster table in technical.md → Waiting. A babysitter holding its PR claim is waiting on CI
// whatever the roster says, and an unknown state is never acted on.
export function nextAction(title: LaunchTitle, agent: Agent | undefined, claimLive: boolean): IdAction {
  if (title.sub === "babysit" && claimLive) return { kind: "wait" };
  if (!agent || endedJob(agent)) return { kind: "close-out" };
  if (agent.state === "blocked" && agent.waitingFor) return { kind: "attach", waitingFor: agent.waitingFor };
  if (agent.state === "blocked") return title.sub === "babysit" ? { kind: "close-out" } : { kind: "hand-off" };
  return { kind: "wait" };
}

export function actionLines(entry: LaunchedEntry, action: IdAction): string[] {
  if (action.kind === "attach" && entry.id.startsWith("codex-")) return [entry.title + " held · " + action.waitingFor];
  if (action.kind === "attach") return [`Needs you: ${entry.title} · ${entry.id} waits on ${action.waitingFor} → claude attach ${entry.id}`];
  if (action.kind === "hand-off") return [`Hand off now → SendMessage "${entry.title}" (${entry.id} ended its turn on text)`];
  return [];
}

export function afterCloseOut(entry: LaunchedEntry, title: LaunchTitle, verdict: CloseOut, gone: boolean, at: string): CloseOutOutcome {
  const who = `${entry.title} · ${entry.id}`;
  if (verdict.kind === "waiting") return { remove: false, lines: [] };
  if (verdict.kind === "missing") {
    const missing = verdict.missing.join(", ");
    return { remove: false, lines: [gone ? `Needs you: ${who} is gone; close-out missing ${missing}` : who + " held · " + missing] };
  }
  if (verdict.failedStart && title.sub === "execute" && title.phase) return {
    remove: true, relaunch: { spec: title.spec, phase: title.phase }, lines: ["Retired " + who + " · stopped before claim"],
    log: at + " retired " + entry.id + " · " + entry.title + " · stopped before claim" };
  if (title.sub === "babysit") return { remove: true, lines: [`Babysitter ${who}: ${verdict.report}`], log: `${at} ${entry.title} finished · ${verdict.report} · stopped ${entry.id}` };
  const lines = [`Closed out ${who} · ${verdict.report}`];
  const relaunch = verdict.repeat && title.phase ? { spec: title.spec, phase: title.phase } : undefined;
  const evidence = verdict.publication?.pruned ? " · verified prune " + verdict.publication.head : "";
  return { remove: true, lines, log: `${at} ${title.spec} ${title.phase} done · close-out ok · stopped ${entry.id}${evidence}`, ...(relaunch ? { relaunch } : {}) };
}
