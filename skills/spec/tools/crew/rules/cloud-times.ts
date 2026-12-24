import { occupies, type Worker } from "./crews";

// What may be concluded from the branch of a cloud worker, which is all there is to see of it. Time counts until the branch
// was last read, never until now: a computer that slept knows nothing about the night.

export interface PushedBranch {
  // Absent: nobody found it on origin.
  tip?: string;
  // When that tip was seen for the first time.
  since?: number;
  // When the last round that read it began. 0: none did.
  readAt: number;
}

const MINUTE_MS = 60_000;
const ARRIVES_WITHIN_MS = 15 * MINUTE_MS;
// Its rules ask for a push every 30 minutes.
const QUIET_AFTER_MS = 45 * MINUTE_MS;

export const hasPushed = ({ cloud }: Pick<Worker, "cloud">, { tip }: PushedBranch): boolean => tip !== undefined && tip !== cloud?.base;

type Sent = Pick<Worker, "state" | "message" | "sentAt">;

// Until when a start or a message without an answer can still show in its commits.
function answersBy({ state, message, sentAt = 0 }: Sent): number | undefined {
  if (state === "uncertain") return sentAt + ARRIVES_WITHIN_MS;
  return message && sentAt + QUIET_AFTER_MS;
}

export const isTooLate = (worker: Sent, { readAt }: PushedBranch): boolean => readAt >= (answersBy(worker) ?? Infinity);

export const isQuiet = ({ sentAt = 0 }: Pick<Worker, "sentAt">, { since = 0, readAt }: PushedBranch): boolean => readAt - Math.max(since, sentAt) >= QUIET_AFTER_MS;

// What a crew's last look knew: when it was, and which commit it brought home or found that it can't.
export interface LookedAt { at: number; tip?: string }

// Why that crew has to look again. Only a round that began after its look can know more than it.
export function cloudNews(worker: Worker, branch: PushedBranch, { at, tip = worker.cloud?.base }: LookedAt): string | undefined {
  if (!worker.cloud || !occupies(worker) || branch.readAt <= at) return undefined;
  if (hasPushed(worker, branch) && branch.tip !== tip) return `${worker.title} pushed in the cloud`;
  return isTooLate(worker, branch) ? `${worker.title} gave no answer in the cloud` : undefined;
}
