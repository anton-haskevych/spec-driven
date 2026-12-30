import { counted } from "../core/counted";
import { previewPaths } from "../core/preview-paths";
import type { InTheWay } from "../publish/sync-main";

// How long a failed round is left alone. An outage lasts longer than that, and every waiting session would try.
export const RETRY_MS = 60_000;
// GitHub counts these calls, Git's are free. A command that only looks has less need of them than a crew that waits.
export const PULLS_EVERY_MS = 30_000;

// The branches and copies of others. Nobody waits for those, and a round of an older version doesn't read them.
const LEFT_EVERY_MS = 60_000;

export const leftDue = ({ left, problem }: { left: number; problem?: unknown }, now: number, every: number): boolean =>
  problem === undefined && now - left >= Math.max(every, LEFT_EVERY_MS);

export interface Due {
  now: number;
  every: number;
  // When the last round began, and whether something went wrong in it.
  tried: number | undefined;
  problem: boolean;
  // When Git's part was last read, and what that has to be newer than.
  read: number;
  after?: number;
}

export function roundDue({ now, every, tried, problem, read, after }: Due): boolean {
  // Never tried, or the clock went back.
  if (tried === undefined || tried > now) return true;
  const age = now - tried;
  if (problem && read < tried) return age >= RETRY_MS;
  return age >= every || (after !== undefined && read <= after);
}

// `asked`: when GitHub was last asked, and whether it left the question open.
export function pullsDue({ now, every, asked, problem }: { now: number; every: number; asked: number | undefined; problem: boolean }): boolean {
  if (asked === undefined || asked > now) return true;
  return now - asked >= (problem ? Math.max(every, RETRY_MS) : every);
}

export function mainFolderText(behind: number, inTheWay: InTheWay): string {
  const what = inTheWay.kind === "commits" ? "Commits that are only here are in the way."
    : `Your edit${inTheWay.paths.length === 1 ? "" : "s"} in ${previewPaths(inTheWay.paths)} ${inTheWay.paths.length === 1 ? "is" : "are"} in the way.`;
  return `Main is ${counted(behind, "commit")} behind. ${what} It was left alone.`;
}
