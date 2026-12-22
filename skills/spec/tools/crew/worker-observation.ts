import type { RuntimeSession } from "../runtime/sessions";
import type { CloseOutFacts } from "./close-out";
import type { WorkerControl, WorkerHandle } from "./worker-ownership";

type ProcessStatus = "clear" | "present" | "unknown";
type Completion = {
  handle: WorkerHandle;
  text: string;
  facts: ({ kind: "execute" } & Omit<CloseOutFacts, "crewLine">) | { kind: "babysit"; claimLive: boolean };
};

export interface WorkerObservation {
  handle: WorkerHandle;
  newestTurn: string;
  activity: "running" | "completed" | "interrupted" | "failed" | "unknown";
  attention?: RuntimeSession["attention"];
  children?: { foreground: ProcessStatus; yielded: ProcessStatus; descendants: ProcessStatus };
  completion?: Completion;
  control?: WorkerControl & { handle: WorkerHandle; outcome: "acknowledged" | "failed" | "unknown" };
}
