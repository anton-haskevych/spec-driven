import type { PickupConfirmation } from "../../commands/managed-pickup";
import type { Result } from "../../core/result";
import { type CodexInstallation } from "../codex/installation";
import { type ClaudeEntryReceipt } from "./active-capture";

type Request = { cwd: string; request: string; generation: string; action: "resume" | "confirm" };
type Scope = {
  action: Request["action"]; request: string; generation: string; receipt: ClaudeEntryReceipt;
  codex: CodexInstallation; confirmation: PickupConfirmation; packDigest: string;
  firstStart?: { step: "sync" | "start"; prior: string };
};
type Evidence = { scope: Scope; turn: string } & (
  | { kind: "orientation" }
  | { kind: "confirmed-resume"; completed: string; approved: boolean; unanswered: boolean }
);

export interface ClaudePickupAuthority {
  read(scope: Scope, signal: AbortSignal): Promise<Result<Evidence>>;
}

