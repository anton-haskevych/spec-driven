import type { Result } from "../core/result";
import type { Liveness } from "../runtime/liveness";

// Who works on a phase, as this computer's hub keeps it. One field per column.
export interface ClaimRow {
  project: string;
  spec: string;
  // Or `pr-<group>` for a PR group.
  phase: string;
  session: string;
  person: string;
  machine: string;
  cwd: string;
  branch?: string;
  takenAt: number;
  // The commit its ref on origin points to. Without one nobody knows whether origin has it.
  remoteSha?: string;
  // Its ref is being deleted. Its worker can't come back meanwhile.
  releasing?: true;
}

// What an ended session left in its folder.
export type LeftBehind = { files: number; commits: number } | { unread: string };

export interface EndedHolder {
  machine: string;
  liveness: Liveness;
  left: LeftBehind;
  // Whether this session's worker has its place again. Then it is about to wake.
  returning: boolean;
}

const refuse = (reason: string) => ({ ok: false, reason } as const);
const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

// The claim of a session that ended goes back when nothing is left behind. With work left it stays, and a person
// continues it. Whether a session on another computer ended is something nobody here can know.
export function releaseOfEnded(claim: ClaimRow, { machine, liveness, left, returning }: EndedHolder): Result<ClaimRow> {
  if (claim.releasing) return { ok: true, value: claim };
  if (claim.machine !== machine) return refuse(`it is held on ${claim.machine}`);
  if (returning || liveness.kind === "running") return refuse("somebody works on it");
  if (liveness.kind === "unknown") return refuse(liveness.reason);
  if ("unread" in left) return refuse(left.unread);
  const work = [...(left.files ? [counted(left.files, "edited file")] : []), ...(left.commits ? [counted(left.commits, "unsent commit")] : [])];
  if (work.length) return refuse(`it is stopped, with ${work.join(" and ")}`);
  return { ok: true, value: { ...claim, releasing: true } };
}
