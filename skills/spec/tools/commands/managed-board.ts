import { type FieldIntent } from "../plan/ops/field";
import { type SessionMode } from "../sessions/session-doc";
import { type CardRequest } from "./managed-cards";
import { type CompletionRequest } from "./managed-completion";
import { type ExportRequest } from "./managed-export";
import { type PrSyncRequest } from "./managed-pr-sync";
import { type ManagedPlanRequest } from "./managed-plan";
import { type QuestionRequest } from "./managed-questions";
import { type ProgressRequest } from "./managed-progress";

type Registration = { action: "register"; mode: SessionMode; spec: string; title?: string };
type Operation = { action: "pr-status" } | Registration | CompletionRequest | PrSyncRequest | ManagedPlanRequest | ExportRequest | QuestionRequest | ProgressRequest | CardRequest | { action: "end" } | { action: "sync" | "status" }
  | { action: "field"; intent: Omit<FieldIntent, "expected">; prior?: string | null };

export type ManagedBoardRequest = Operation & { generation: string };


