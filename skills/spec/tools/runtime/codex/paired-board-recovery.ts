import { type Attempt } from "../../record/replay";

export type RecoveryMode = "reconcile" | "retry";
export interface RecoveryScope {
  mode: RecoveryMode;
  n: number;
  attempt: Attempt;
  head: string;
  base: string;
}

