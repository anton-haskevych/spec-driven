import { counted } from "../core/counted";
import type { Result } from "../core/result";
import type { ClaimRow } from "./claim-row";

// What an ended session left in its folder.
export type LeftBehind = { files: number; commits: number } | { unread: string };

export interface EndedHolder {
  machine: string;
  liveness: { kind: "running" | "ended" } | { kind: "unknown"; reason: string };
  left: LeftBehind;
  // Whether this session's worker has its place again. Then it is about to wake.
  returning: boolean;
  // Its crew starts the phase again in that folder and tells the next worker about the work there.
  crewGoesOn: boolean;
}

const refuse = (reason: string) => ({ ok: false, reason } as const);

// Undefined: nothing that anybody could still need.
export function describeLeft(left: LeftBehind): string | undefined {
  if ("unread" in left) return undefined;
  return [...(left.files ? [counted(left.files, "edited file")] : []), ...(left.commits ? [counted(left.commits, "unsent commit")] : [])].join(" and ") || undefined;
}

// The claim of a session that ended goes back when nothing is left behind. With work left it stays, and a person
// continues it. Whether a session on another computer ended is something nobody here can know.
export function releaseOfEnded(claim: ClaimRow, { machine, liveness, left, returning, crewGoesOn }: EndedHolder): Result<ClaimRow> {
  if (claim.releasing) return { ok: true, value: claim };
  if (claim.machine !== machine) return refuse(`it is held on ${claim.machine}`);
  if (returning || liveness.kind === "running") return refuse("somebody works on it");
  if (liveness.kind === "unknown") return refuse(liveness.reason);
  if (crewGoesOn) return { ok: true, value: { ...claim, releasing: true } };
  if ("unread" in left) return refuse(left.unread);
  const work = describeLeft(left);
  if (work) return refuse(`it is stopped, with ${work}`);
  return { ok: true, value: { ...claim, releasing: true } };
}
