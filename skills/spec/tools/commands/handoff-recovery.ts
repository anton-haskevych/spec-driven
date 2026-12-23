import type { HandoffRequest } from "../publish/managed-handoff";

export interface HandoffRecovery {
  request: HandoffRequest;
  main: string;
  board: string | null;
}

