import type { FoundStart, StartLookup } from "../../runtime/worker-host";

// What became of a session that was started, for whoever keeps a row about it.
export type StartFate =
  | { kind: "arrived"; start: FoundStart }
  | { kind: "never"; reason: string }
  // Nobody can tell yet. It is never started again before that is settled.
  | { kind: "unknown"; reason: string };

// A host may still act on a request whose sender died. After this long it doesn't.
const LATEST_ARRIVAL_MS = 2 * 60_000;

export const canStillArrive = (sentAt: number | undefined, now: number): boolean => now - (sentAt ?? now) < LATEST_ARRIVAL_MS;

export function fateOfLostStart(lookup: StartLookup, sentAt: number | undefined, now: number): StartFate {
  switch (lookup.kind) {
    case "found": return { kind: "arrived", start: lookup.worker };
    case "unknown": return lookup;
    case "absent": return canStillArrive(sentAt, now) ? { kind: "unknown", reason: "it was sent a moment ago and can still arrive" } : { kind: "never", reason: "it was sent and never arrived" };
  }
}
