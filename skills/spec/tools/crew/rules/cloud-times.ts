import type { CloudReport } from "./cloud-report";
import type { CloudRun } from "./cloud-run";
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
const CLOSED_AFTER_MS = 30 * MINUTE_MS;

export const hasPushed = ({ cloud }: Pick<Worker, "cloud">, { tip }: PushedBranch): boolean => tip !== undefined && tip !== cloud?.base;

type Sent = Pick<Worker, "state" | "message" | "sentAt">;

// Until when a start or a message without an answer can still show in its commits.
function answersBy({ state, message, sentAt = 0 }: Sent): number | undefined {
  if (state === "uncertain") return sentAt + ARRIVES_WITHIN_MS;
  return message && sentAt + QUIET_AFTER_MS;
}

export const isTooLate = (worker: Sent, { readAt }: PushedBranch): boolean => readAt >= (answersBy(worker) ?? Infinity);

export const isQuiet = ({ sentAt = 0 }: Pick<Worker, "sentAt">, { since = 0, readAt }: PushedBranch): boolean => readAt - Math.max(since, sentAt) >= QUIET_AFTER_MS;

type Said = Pick<CloudReport, "state" | "doneTooEarly">;

// It can't go on before somebody here does something: with its question, its answer or its "done".
export function waitsForUs({ returned = [], question }: CloudRun, tip: string, { state, doneTooEarly }: Said): boolean {
  const isAnswered = (sha: string) => question?.sha === sha && question.answerNumber !== undefined;
  if (question?.sha === tip && !isAnswered(tip)) return true;
  if (state.kind === "parked") return !isAnswered(state.sha);
  return (state.kind === "done" || doneTooEarly === true) && !isAnswered(tip) && !returned.some((each) => each.tip === tip && each.message !== undefined);
}

export const hadSecondChance = ({ cloud }: Pick<Worker, "cloud">, { since = 0 }: PushedBranch): boolean => (cloud?.secondChanceAt ?? -1) > since;

// Its last message got no confirmation and no push since, and nobody waits for one any more.
export const isUnheard = ({ cloud, message, sentAt = 0 }: Pick<Worker, "cloud" | "message" | "sentAt">, { since = 0 }: PushedBranch, { acknowledged }: Pick<CloudReport, "acknowledged">): boolean =>
  message === undefined && acknowledged < (cloud?.lastNumber ?? 0) && since <= sentAt;

// What its silence asks for: to write to it once more, and then to close it.
export function silenceOf(worker: Worker, branch: PushedBranch, said?: Said): "nudge" | "close" | undefined {
  const { cloud } = worker;
  if (!cloud || (branch.tip !== undefined && said && waitsForUs(cloud, branch.tip, said))) return undefined;
  if (!hadSecondChance(worker, branch)) return isQuiet(worker, branch) ? "nudge" : undefined;
  return branch.readAt - cloud.secondChanceAt! >= CLOSED_AFTER_MS ? "close" : undefined;
}

// What a crew's last look knew: when it was, and which commit it brought home or found that it can't.
export interface LookedAt { at: number; tip?: string; now: number }

// Why that crew has to look again. Only a round that began after its look can know more than it.
export function cloudNews(worker: Worker, branch: PushedBranch, { at, tip = worker.cloud?.base, now }: LookedAt): string | undefined {
  const { cloud } = worker;
  if (!cloud || !occupies(worker)) return undefined;
  // The clock decides that, not origin.
  if (cloud.leaves && at < cloud.leaves.by && now >= cloud.leaves.by) return `${worker.title} had its five minutes`;
  if (branch.readAt <= at) return undefined;
  if (hasPushed(worker, branch) && branch.tip !== tip) return `${worker.title} pushed in the cloud`;
  if (hadSecondChance(worker, branch) && branch.readAt - cloud.secondChanceAt! >= CLOSED_AFTER_MS) return `${worker.title} stayed quiet in the cloud`;
  return isTooLate(worker, branch) ? `${worker.title} gave no answer in the cloud` : undefined;
}
