import { occupies, type Worker } from "./crews";

// Whether the machines in Claude's cloud come up at all. Claude says "started" before the setup of the machine runs, so only
// what a worker pushed shows that it began.

type Row = Pick<Worker, "state" | "sentAt" | "cloud">;

// Something it pushed came home, came back to it or stayed on its own branch.
export const hasArrived = ({ cloud }: Pick<Worker, "cloud">): boolean =>
  cloud !== undefined && (cloud.carried !== undefined || cloud.stayed !== undefined || (cloud.returned ?? []).length > 0);

// It was sent and is over, and nothing ever came from it. One that a person ended says nothing about the machine.
export function neverArrived(row: Row): boolean {
  if (!row.cloud || hasArrived(row)) return false;
  return row.state === "withdrawn" ? row.sentAt !== undefined : !occupies(row) && row.cloud.leaves?.why === "silent";
}

const PAUSE_MS = 60 * 60_000;

// `room`: how many a crew may send by itself all the same.
export interface Doubt { dead: Worker; room: 0 | 1 }

// The newest one that never arrived speaks for all, until one that was started after it arrives. For an hour nobody follows
// it, then one at a time. By madeAt, because each message changes sentAt. `hasPushed`: this computer saw a push of it. Its own
// crew brings that home, and can take long.
export function doubtAboutCloud(rows: readonly Worker[], now: number, hasPushed: (worker: Worker) => boolean): Doubt | undefined {
  const there = rows.filter(({ cloud }) => cloud), dead = there.filter(neverArrived).reduce<Worker | undefined>((newest, row) => newest && newest.madeAt >= row.madeAt ? newest : row, undefined);
  if (!dead) return undefined;
  const later = there.filter(({ madeAt }) => madeAt > dead.madeAt);
  if (later.some((row) => hasArrived(row) || hasPushed(row))) return undefined;
  // Nobody closes the workers of a crew that is paused, so one that is there for long is no reason to wait.
  const isTried = later.some((row) => occupies(row) && now - row.madeAt < PAUSE_MS);
  return { dead, room: isTried || now - (dead.leftAt ?? dead.madeAt) < PAUSE_MS ? 0 : 1 };
}
