import type { CloseFacts } from "./facts";
import { keepsWork, settledBy, type OpenPoint, type PointCode } from "./open-point";

// What `finish` does and in which order. It keeps no progress of its own: every step can run twice, and the next run sees
// from the facts what is left.
export type Step = "set-status" | "send" | "tidy" | "give-back" | "end-session" | "clean-up";

const SENDS: readonly PointCode[] = ["unfinished-save", "unpushed", "pending-docs", "not-merged-back"];

// While the phase is still this session's. What only somebody else can settle keeps the work here, so nothing is begun.
export function stepsBefore(points: readonly OpenPoint[]): Step[] {
  const open = points.filter(keepsWork), codes = open.map(({ code }) => code);
  if (open.some((point) => settledBy(point) !== "finish")) return [];
  return [...codes.includes("status") ? ["set-status" as const] : [], ...codes.some((code) => SENDS.includes(code)) ? ["send" as const] : []];
}

// Lines the board made superfluous. It never keeps a session.
export const tidies = ({ remote }: CloseFacts): Step[] => remote.kind === "read" && remote.isJoined ? ["tidy"] : [];

// Once the phase is somebody else's or free. A session with work on another spec goes on.
export const stepsAfter = ({ remote }: CloseFacts): Step[] =>
  [...remote.kind === "read" && remote.elsewhere.length > 0 ? [] : ["end-session" as const], ...remote.kind === "read" && remote.publishing ? [] : ["clean-up" as const]];
