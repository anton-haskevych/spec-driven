import type { CloudReport } from "./cloud-report";
import { occupies, type CloudRun, type Returned, type ReturnReason, type Worker } from "./crews";

// What happens next with the work of a cloud worker that has its place. Its branch and the board were read, and the row says how far it got.

export interface CloudSeen {
  // Absent: its branch is not on origin.
  tip?: string;
  report: CloudReport;
  // The tasks of its phase that the board shows as open.
  open: ReadonlySet<string>;
  // What is wrong and was not said to it yet.
  unsaid: readonly string[];
}

export type CloudStep =
  // Its newest commit goes to the phase's branch, and the tasks it names are ticked.
  | { kind: "land"; tip: string }
  | { kind: "deliver"; tip: string }
  // It ends unfinished. What it said last is kept for whoever goes on.
  | { kind: "hand over" }
  | { kind: "turn back"; tip: string; about: ReturnReason };

const cameBack = ({ returned = [] }: CloudRun, tip: string, ...reasons: ReturnReason[]) => returned.some((each) => each.tip === tip && reasons.includes(each.about));

export const isClosingDue = ({ cloud }: Pick<Worker, "cloud">, now: number): boolean => cloud?.closing !== undefined && cloud.closing.by <= now;

const openTasksIn = ({ report, open }: Pick<CloudSeen, "report" | "open">) => report.tasks.filter(({ id }) => open.has(id));

// The first that fits. A commit that came back is passed over, so that a worker that is to end always does.
export function nextCloudStep(worker: Worker, seen: CloudSeen, now: number): CloudStep | undefined {
  const { cloud } = worker;
  if (!cloud || !occupies(worker)) return undefined;
  const { tip, report, unsaid } = seen, end = isClosingDue(worker, now) ? { kind: "hand over" } as const : undefined;
  if (tip === undefined || tip === cloud.base) return end;
  if ((tip !== cloud.carried || openTasksIn(seen).length) && !cameBack(cloud, tip, "moved", "key")) return { kind: "land", tip };
  if (report.state.kind === "done" && !cameBack(cloud, tip, "moved", "key", "conflict", "doctor")) return { kind: "deliver", tip };
  if (end) return end;
  return unsaid.length ? { kind: "turn back", tip, about: report.doneTooEarly ? "done" : "notes" } : undefined;
}

// Others pushed, or it wrote something nobody can read. The worker settles both by itself, however often they come.
const COUNTS: Record<ReturnReason, boolean> = { moved: false, notes: false, done: true, conflict: true, key: true, doctor: true };

// Who hears that something came back. Nobody writes to a worker that is about to end.
export function whoHears({ closing, returned = [] }: CloudRun, { about, tip }: Returned): "worker" | "person" | "nobody" {
  if (closing) return "nobody";
  return COUNTS[about] && returned.some((each) => each.about === about && each.tip !== tip) ? "person" : "worker";
}

export function withReturned(worker: Worker, back: Returned): Worker {
  const { cloud } = worker;
  return cloud ? { ...worker, cloud: { ...cloud, returned: [...cloud.returned ?? [], back] } } : worker;
}
