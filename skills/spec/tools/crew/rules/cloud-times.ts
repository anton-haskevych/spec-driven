import type { CloudReport } from "./cloud-report";
import type { CloudRun } from "./cloud-run";
import { cloudKey, occupies, type Worker } from "./crews";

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

// How long it may say nothing, and how long after its second chance. A machine that comes up pushes within a minute or two.
const AT_WORK = { quietMs: QUIET_AFTER_MS, lastMs: 30 * MINUTE_MS }, NOT_THERE_YET = { quietMs: ARRIVES_WITHIN_MS, lastMs: ARRIVES_WITHIN_MS };

export const hasPushed = ({ cloud }: Pick<Worker, "cloud">, { tip }: PushedBranch): boolean => tip !== undefined && tip !== cloud?.base;

// The commit its branch was cut from is no push, whenever it was first seen.
const lastPush = (worker: Pick<Worker, "cloud">, branch: PushedBranch): number => hasPushed(worker, branch) ? branch.since ?? 0 : 0;

const patience = (worker: Pick<Worker, "cloud">, branch: PushedBranch) => hasPushed(worker, branch) ? AT_WORK : NOT_THERE_YET;

export function reportsSilence(worker: Pick<Worker, "host">): boolean {
  switch (cloudKey(worker.host)) {
    case "codex-cloud": return true;
    case "claude-cloud": return false;
  }
}

export const QUIET_MINUTES = 20;

// What was heard when. Nobody was quiet while origin could not be asked.
export function quietSince(worker: Worker, branch: PushedBranch): number | undefined {
  const due = quietDeadline(worker, branch);
  return due !== undefined && branch.readAt >= due ? due : undefined;
}

function quietDeadline(worker: Worker, branch: PushedBranch): number | undefined {
  const { cloud } = worker;
  if (!cloud || !reportsSilence(worker) || !occupies(worker) || worker.state === "starting" || cloud.leaves || cloud.waitingFor) return;
  if (cloud.question && (cloud.question.pending || cloud.question.answerNumber === undefined)) return;
  return Math.max(lastPush(worker, branch), worker.sentAt ?? worker.madeAt, cloud.resolvedAt ?? 0) + QUIET_MINUTES * MINUTE_MS;
}

type Sent = Pick<Worker, "host" | "state" | "message" | "sentAt" | "cloud">;

// Until when a start or a message without an answer can still show in its commits.
function answersBy({ state, message, sentAt: issued = 0, cloud }: Sent): number | undefined {
  if (cloud?.waitingFor) return undefined;
  const sentAt = Math.max(issued, cloud?.resolvedAt ?? 0);
  if (state === "uncertain") return sentAt + ARRIVES_WITHIN_MS;
  return message && sentAt + QUIET_AFTER_MS;
}

export const isTooLate = (worker: Sent, { readAt }: PushedBranch): boolean => !reportsSilence(worker) && readAt >= (answersBy(worker) ?? Infinity);

export const isQuiet = (worker: Pick<Worker, "host" | "sentAt" | "cloud">, branch: PushedBranch): boolean =>
  !reportsSilence(worker) && !worker.cloud?.waitingFor && branch.readAt - Math.max(lastPush(worker, branch), worker.sentAt ?? 0, worker.cloud?.resolvedAt ?? 0) >= patience(worker, branch).quietMs;

type Said = Pick<CloudReport, "state" | "doneTooEarly">;

// It can't go on before somebody here does something: with its question, its answer or its "done".
export function waitsForUs({ returned = [], question }: CloudRun, tip: string, { state, doneTooEarly }: Said): boolean {
  const isAnswered = (sha: string) => question?.sha === sha && !question.pending && question.answerNumber !== undefined;
  if (question?.sha === tip && !isAnswered(tip)) return true;
  if (state.kind === "parked") return !isAnswered(state.sha);
  return (state.kind === "done" || doneTooEarly === true) && !isAnswered(tip) && !returned.some((each) => each.tip === tip && each.message !== undefined);
}

export const hadSecondChance = (worker: Pick<Worker, "cloud">, branch: PushedBranch): boolean => (worker.cloud?.secondChanceAt ?? -1) > Math.max(lastPush(worker, branch), worker.cloud?.resolvedAt ?? 0);

const isOver = (worker: Pick<Worker, "cloud">, branch: PushedBranch): boolean =>
  hadSecondChance(worker, branch) && branch.readAt - worker.cloud!.secondChanceAt! >= patience(worker, branch).lastMs;

// Its last message got no confirmation and no push since, and nobody waits for one any more.
export const isUnheard = (worker: Pick<Worker, "cloud" | "message" | "sentAt">, branch: PushedBranch, { acknowledged }: Pick<CloudReport, "acknowledged">): boolean =>
  worker.message === undefined && acknowledged < (worker.cloud?.lastNumber ?? 0) && lastPush(worker, branch) <= (worker.sentAt ?? 0);

// What its silence asks for: to write to it once more, and then to close it.
export function silenceOf(worker: Worker, branch: PushedBranch, said?: Said): "nudge" | "close" | undefined {
  const { cloud } = worker;
  if (!cloud || reportsSilence(worker) || cloud.waitingFor || cloud.question?.pending || (branch.tip !== undefined && said && waitsForUs(cloud, branch.tip, said))) return undefined;
  if (!hadSecondChance(worker, branch)) return isQuiet(worker, branch) ? "nudge" : undefined;
  return isOver(worker, branch) ? "close" : undefined;
}

// What a crew's last look knew: when it was, and which commit it brought home or found that it can't.
// `readAt`: when the branches of quiet workers had been read by then, which an outage keeps old.
export interface LookedAt { at: number; readAt?: number; tip?: string; now: number }

// Why that crew has to look again. Only a round that began after its look can know more than it.
export function cloudNews(worker: Worker, branch: PushedBranch, { at, readAt = at, tip = worker.cloud?.base, now }: LookedAt): string | undefined {
  const { cloud } = worker;
  if (!cloud || !occupies(worker)) return undefined;
  // The clock decides that, not origin.
  if (cloud.leaves && at < cloud.leaves.by && now >= cloud.leaves.by) return `${worker.title} had its five minutes`;
  if (branch.readAt > at && hasPushed(worker, branch) && branch.tip !== tip) return `${worker.title} pushed in the cloud`;
  if (reportsSilence(worker)) {
    const due = quietSince(worker, branch);
    return due !== undefined && Math.min(at, readAt) < due ? `${worker.title} has been quiet in the cloud` : undefined;
  }
  if (branch.readAt <= at || cloud.waitingFor) return undefined;
  if (isOver(worker, branch)) return `${worker.title} stayed quiet in the cloud`;
  return isTooLate(worker, branch) ? `${worker.title} gave no answer in the cloud` : undefined;
}
