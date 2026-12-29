import type { CloudReport } from "./cloud-report";
import type { CloudRun, Leaving, Returned, ReturnReason } from "./cloud-run";
import { occupies, type Worker } from "./crews";

// What happens next with the work of a cloud worker that has its place. Its branch and the board were read, and the row says how far it got.

export interface CloudSeen {
  // Absent: its branch is not on origin.
  tip?: string;
  report: CloudReport;
  // The tasks of its phase that the board shows as open.
  open: ReadonlySet<string>;
  // What is wrong and was not said to it yet.
  unsaid: readonly string[];
  // What a person answered to its question.
  answer?: string;
  // Its question is neither on the board nor on its way there.
  isUnasked?: boolean;
  // Undefined while its silence means nothing.
  silence?: "nudge" | "close" | "rest";
  // Nothing is said a second time then.
  hadSecondChance?: boolean;
}

export type CloudStep =
  // Its newest commit goes to the phase's branch, and the tasks it names are ticked.
  | { kind: "land"; tip: string }
  | { kind: "deliver"; tip: string }
  // It ends unfinished. What it said last is kept for whoever goes on.
  | { kind: "hand over"; why: Leaving["why"] }
  | { kind: "ask"; sha: string; question: string }
  | { kind: "answer"; text: string }
  // Asks whether it is still there.
  | { kind: "retry stop"; number: number }
  | { kind: "nudge" }
  // The week's limit is used up. Its second chance begins again after that.
  | { kind: "rest" }
  | { kind: "turn back"; tip: string; about: ReturnReason };

const cameBack = ({ returned = [] }: CloudRun, tip: string, ...reasons: ReturnReason[]) => returned.some((each) => each.tip === tip && reasons.includes(each.about));

export const isLeavingDue = ({ cloud }: Pick<Worker, "cloud">, now: number): boolean => cloud?.leaves !== undefined && cloud.leaves.by <= now;

const openTasksIn = ({ report, open }: Pick<CloudSeen, "report" | "open">) => report.tasks.filter(({ id }) => open.has(id));

// The first that fits. A commit that came back is passed over, so that a worker that is to end always does.
export function nextCloudStep(worker: Worker, seen: CloudSeen, now: number): CloudStep | undefined {
  const { cloud } = worker;
  if (!cloud || !occupies(worker)) return undefined;
  const { tip, report } = seen, isNew = tip !== undefined && tip !== cloud.base;
  if (cloud.delivered && tip !== cloud.delivered && cloud.leaves?.why === "stopped")
    return isLeavingDue(worker, now) ? { kind: "hand over", why: "stopped" } : undefined;
  if (isNew && (tip !== cloud.carried || openTasksIn(seen).length) && !cameBack(cloud, tip, "moved", "key")) return { kind: "land", tip };
  if (isNew && report.state.kind === "done" && !cameBack(cloud, tip, "moved", "key", "conflict", "doctor")) return { kind: "deliver", tip };
  if (cloud.leaves) {
    if (isLeavingDue(worker, now)) return { kind: "hand over", why: cloud.leaves.why };
    return cloud.leaves.retry && !worker.message && report.state.kind === "working" ? { kind: "retry stop", number: cloud.leaves.retry } : undefined;
  }
  if (cloud.waitingFor) return undefined;
  if (seen.silence === "rest") return { kind: "rest" };
  return seen.silence === "close" ? { kind: "hand over", why: "silent" } : nextWord(worker, cloud, seen);
}

// What is said to it, or asked for it.
function nextWord({ message }: Worker, cloud: CloudRun, { tip, report, unsaid, answer, isUnasked, silence, hadSecondChance }: CloudSeen): CloudStep | undefined {
  const { question } = cloud, { state } = report, number = question?.answerNumber;
  const isOut = number !== undefined && message !== undefined, isHeard = report.answerConfirmed ?? (number !== undefined && report.acknowledged >= number);
  if (answer !== undefined && !isOut && !isHeard && (number === undefined || question?.pending || !hadSecondChance)) return { kind: "answer", text: answer };
  if (state.kind === "parked" && !isOut && (question?.sha !== state.sha || (isUnasked && number === undefined))) return { kind: "ask", sha: state.sha, question: state.question };
  if (unsaid.length && tip !== undefined) return { kind: "turn back", tip, about: report.doneTooEarly ? "done" : "notes" };
  return silence === "nudge" ? { kind: "nudge" } : undefined;
}

// Others pushed, or it wrote something nobody can read. The worker settles both by itself, however often they come.
const COUNTS: Record<ReturnReason, boolean> = { moved: false, notes: false, done: true, conflict: true, key: true, doctor: true };

// Who hears that something came back. Nobody writes to a worker that is about to end.
export function whoHears({ leaves, returned = [] }: CloudRun, { about, tip }: Returned): "worker" | "person" | "nobody" {
  if (leaves) return "nobody";
  return COUNTS[about] && returned.some((each) => each.about === about && each.tip !== tip) ? "person" : "worker";
}
