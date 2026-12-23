import { type ClaudeAttempt } from "../codex/pre-send-recovery";
import { type FileHistory } from "../codex/shared-handoff-scope";
import { type JoinedApproval } from "./paired-joined";
import { type ActiveClaudeAuthority, type ClaudeAuthority, type ClaudeStepScope } from "./paired-progress-entry";

type Scope = ClaudeStepScope & { path: string; note: string } & (
  | { action: "file-note" }
  | JoinedApproval
  | { action: "handoff"; history: FileHistory; noteTurn: string; retry?: ClaudeAttempt & { fingerprint: string; rejected?: true }; destination: {
      originKey: string; branch: string; docs: string; release: true; endRegistration: boolean;
    } }
);
export type ClaudeHandoffAuthority = ClaudeAuthority<Scope>;
export type ActiveHandoffAuthority = ActiveClaudeAuthority<Scope>;


