import { describeLiveness, type Liveness } from "../../runtime/liveness";

interface Seen {
  liveness: Liveness;
  // A dialog that only a person can answer.
  waitingFor?: string;
  turnEnded?: boolean;
}

export type Need =
  | { kind: "nothing" }
  | { kind: "person"; waitingFor: string }
  | { kind: "turn-ended" }
  | { kind: "ended" | "unknown"; text: string };

// What a worker needs from its overseer. The tick, the wait and the coordinator all decide from this answer.
export function needOf({ liveness, waitingFor, turnEnded }: Seen): Need {
  if (liveness.kind === "ended") return { kind: "ended", text: describeLiveness(liveness) };
  if (liveness.kind === "unknown") return liveness.starting ? { kind: "nothing" } : { kind: "unknown", text: describeLiveness(liveness) };
  if (waitingFor) return { kind: "person", waitingFor };
  return turnEnded ? { kind: "turn-ended" } : { kind: "nothing" };
}

export function describeNeed(need: Need): string {
  if (need.kind === "person") return "waits for " + need.waitingFor;
  if (need.kind === "turn-ended") return "ended its turn and still holds its work";
  return need.kind === "nothing" ? "working" : need.text;
}
