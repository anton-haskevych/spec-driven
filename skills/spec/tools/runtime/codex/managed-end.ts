import { type HandoffRecovery, type HandoffRequest } from "../../commands/managed-handoff";

export type EndRecovery = { generation: string; handoff: HandoffRecovery };
export type EndOperation = { generation: string } & (
  | { action: "handoff"; request: HandoffRequest }
  | { action: "reconcile-handoff" | "finish-handoff"; recovery: EndRecovery }
);

