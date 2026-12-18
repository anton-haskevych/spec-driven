import { digest, type Facts } from "./wait-state";
import type { Agent } from "../sessions/agents";

export type RosterSnapshot = ReadonlyMap<string, string>;

export function rosterSnapshot(agents: readonly Agent[], ids: readonly string[]): RosterSnapshot {
  const lines = new Map<string, string>();
  for (const id of ids) {
    const agent = agents.find((candidate) => candidate.id === id);
    if (agent) lines.set(id, rosterLine(id, agent));
  }
  return lines;
}

export function workerFacts(agents: readonly Agent[], ids: readonly string[]) {
  const lines = rosterSnapshot(agents, ids);
  const facts: Facts = new Map();
  for (const id of ids) {
    const job = agents.find(a => a.id === id);
    if (job?.state === "working" && !job.waitingFor) continue;
    facts.set(id, digest([job?.sessionId, job?.name, job?.cwd, lines.get(id), job?.identityUnverified]));
  }
  return { facts, lines };
}

export function workerChange(before: Facts, agents: readonly Agent[], ids: readonly string[]) {
  const { facts, lines } = workerFacts(agents, ids);
  const changed = ids.filter(id => facts.get(id) !== before.get(id));
  return [...changed.filter(id => !lines.has(id)).map(id => id + " gone"),
    ...changed.flatMap(id => lines.get(id) ?? [])];
}

function rosterLine(id: string, agent: Agent): string {
  const state = agent.state ?? agent.status ?? "unknown";
  return agent.waitingFor ? `${id} ${state} (${agent.waitingFor})` : `${id} ${state}`;
}
