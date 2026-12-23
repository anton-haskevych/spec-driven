import type { Result } from "../../core/result";
import type { EntryReceipt } from "../codex/entry-success";
import { type InstalledSelection } from "../codex/installed-selection";
import { type ClaudeEntryReceipt } from "./active-capture";
import { type ClaudePickupAuthority } from "./paired-confirm";

type Pickup = Extract<Awaited<ReturnType<ClaudePickupAuthority["read"]>>, { ok: true }>["value"];
export type Confirmed = Extract<Pickup, { kind: "confirmed-resume" }>;

export type ClaudeStepScope = {
  caller: ClaudeEntryReceipt; selectionId: string; request: string; generation: string; receipt: EntryReceipt;
  confirmation: Confirmed["scope"]["confirmation"]; orientation: string; head: string;
};
type StageB = { receipt: EntryReceipt; pickup: Confirmed; orientation: string };
export type ClaudeDecision<S> = { scope: S; stageB: StageB; turn: string; approved: boolean; unanswered: boolean };

export interface ClaudeAuthority<S> {
  read: InstalledSelection["read"];
  authorize(scope: S, signal: AbortSignal): Promise<Result<ClaudeDecision<S>>>;
}

export type ActiveClaudeAuthority<S> = Pick<ClaudeAuthority<S>, "authorize"> & { read?: never };

