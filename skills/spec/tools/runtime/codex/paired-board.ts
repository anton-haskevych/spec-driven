import type { Holder } from "../../claims/remote-payload";
import type { CycleEntryRequest } from "./cycle-entry";
import { type RecoveryScope } from "./paired-board-recovery";
import type { WriterPair } from "./writer-pair";

export type PairedProgress = Extract<CycleEntryRequest["operation"], { action: "note" | "tick" }>;
export type BoardScope = WriterPair & {
  executionPath: string;
  selectionId: string;
  holder: Holder;
  common: string;
  operation: PairedProgress;
  recovery?: RecoveryScope;
};


