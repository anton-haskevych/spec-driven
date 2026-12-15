import { oneLine } from "../../../plan/ops/phase-state";
import type { RecordPort } from "../../../record/ref";
import type { WorkerQuestion } from "./managed-worker-question";
import type { WorkerRun } from "../../../crew/worker-authority";
import type { WorkerHandle } from "../../../crew/worker-ownership";

export const WINDOW_MS = 180_000;

export type DecisionAuthority = { binding: string } & (
  | { kind: "human" }
  | { revision: string; answer: string } & (
    | { kind: "routine" }
    | { kind: "council"; reviewers: readonly string[] }
    | { kind: "delegated"; delegation: string; intervention: true }
  )
);

export interface Notice {
  id: string;
  spec: string;
  phase: string;
  task?: string;
  question: string;
  recommendation: string;
  // The notifier displays the deadline relative to verified delivery, and returns that delivery time.
  windowMs?: number;
  session?: WorkerHandle["session"];
}

export interface Receipt {
  id: string;
  at: number;
}

export interface DecisionPorts {
  record: RecordPort;
  now(): number;
  writerCurrent(run: WorkerRun, tip: string): boolean;
  // The trusted controller supplies its current, independently verified choice, never the worker's recommendation.
  authority(binding: string): DecisionAuthority | undefined;
  notify(notice: Notice): Promise<Receipt | undefined>;
  reconcile(id: string): Promise<Receipt | undefined>;
}

export type DecisionReport = { spec: string; phase: string; id: string } & Resolution;
export type Resolution =
  | { kind: "held" | "decided" | "reconcile" | "council" }
  | { kind: "waiting"; deadline: number };

export type Choice =
  | { kind: "human" | "council" }
  | { kind: "immediate" | "intervention"; answer: string; grant: DecisionAuthority };

const valid = (s: string) => typeof s === "string" && !!s && oneLine(s) === s;

export function choiceFor(question: WorkerQuestion, grant?: DecisionAuthority): Choice {
  const human = { kind: "human" } as const;
  if (question.kind !== "question" || !question.preview || !grant || grant.kind === "human"
    || grant.binding !== question.preview.binding || !valid(grant.revision) || !valid(grant.answer)) return human;
  if (grant.kind === "delegated") {
    if (grant.intervention !== true || !valid(grant.delegation)) return human;
    return { kind: "intervention", answer: grant.answer, grant };
  }
  if (grant.kind === "council") {
    const { reviewers } = grant;
    if (!Array.isArray(reviewers) || reviewers.length < 3 || reviewers.length > 5
      || !reviewers.every(valid) || new Set(reviewers).size !== reviewers.length) return { kind: "council" };
  } else if (grant.kind !== "routine") return human;
  return { kind: "immediate", answer: grant.answer, grant };
}

export function validTime(at: number) {
  return Number.isSafeInteger(at) && at >= 0 && Number.isFinite(new Date(at + WINDOW_MS).getTime());
}
