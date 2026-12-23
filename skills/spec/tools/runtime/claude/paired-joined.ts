import type { JoinedCycleRequest } from "../codex/joined-cycle";
import { type BoardScope } from "../codex/paired-board";
import type { ClaudeAttempt } from "../codex/pre-send-recovery";
import { type FileHistory } from "../codex/shared-handoff-scope";

export interface JoinedApproval {
  action: JoinedCycleRequest["action"];
  featureRetry?: ClaudeAttempt & { base: string; fingerprint: string };
  path: string;
  board: BoardScope;
  history: FileHistory & { board: string };
  destination: { originKey: string; branch: string; docs: string; release: true; endRegistration: true };
}

