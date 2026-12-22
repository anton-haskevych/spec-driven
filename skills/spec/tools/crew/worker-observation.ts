import type { RuntimeSession } from "../runtime/sessions";
import type { WorkerControl, WorkerHandle } from "./worker-ownership";

type ProcessStatus = "clear" | "present" | "unknown";
export interface ExecutionFacts {
  tree?: string;
  dirty: boolean;
  pushed: boolean;
  handedOff: boolean;
  summary?: string;
  claimLive: boolean;
  // A lane worker in spec-branch mode: `pushed` means its recorded commit is in feat/<spec>.
  lane?: { spec: string };
}

type Completion = {
  handle: WorkerHandle;
  text: string;
  facts: ({ kind: "execute" } & ExecutionFacts) | { kind: "babysit"; claimLive: boolean };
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
