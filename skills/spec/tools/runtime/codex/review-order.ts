import type { ProbeRpc } from "./probe-rpc";
import type { Pickup } from "./pickup-state";
import { completeItems } from "./review-delivery";
import type { Assignment } from "./review-entry-native";
import { history, requireEvidence } from "./review-history";

type Events = { id: unknown; agentThreadId: unknown; agentPath: unknown; kind: unknown }[];

export function councilFirst(events: Events, assignments: Record<string, Assignment>) {
  const expected = new Set(Object.keys(assignments).map(name => "/root/" + name));
  if (events.some(event => typeof event.agentPath !== "string" || !expected.has(event.agentPath))) return false;
  let lastCouncil = -1;
  let firstSpecialist = Infinity;
  for (const [seat, assignment] of Object.entries(assignments)) {
    if (!assignment) continue;
    const { id, delivery } = assignment;
    if (!delivery) return false;
    const positions = events.flatMap((event, i) => event.agentThreadId === id ? [i] : []);
    const [start, end] = positions;
    if (positions.length !== 2 || start === undefined || end === undefined) return false;
    const matches = (i: number, kind: string, item: unknown) => events[i]!.kind === kind
      && events[i]!.id === item && events[i]!.agentPath === "/root/" + seat;
    if (!matches(start, "started", delivery.started) || !matches(end, "completed", delivery.completed)) return false;
    if (seat.startsWith("council_")) lastCouncil = Math.max(lastCouncil, end);
    else firstSpecialist = Math.min(firstSpecialist, start);
  }
  return firstSpecialist === Infinity || (lastCouncil >= 0 && lastCouncil < firstSpecialist);
}

export async function verifyReviewOrder(rpc: ProbeRpc, p: Pickup, assignments: Record<string, Assignment>) {
  requireEvidence(p.successor);
  const turns = await history(rpc, p, p.successor, "owner");
  requireEvidence(turns[0]?.id === p.orientation);
  for (const turn of turns) await completeItems(rpc, p.successor, turn);
  const events = turns.flatMap(t => t.items.filter(i => i.type === "subAgentActivity")
    .map(({ id, agentThreadId, agentPath, kind }) => ({ id, agentThreadId, agentPath, kind })));
  requireEvidence(councilFirst(events, assignments));
}
