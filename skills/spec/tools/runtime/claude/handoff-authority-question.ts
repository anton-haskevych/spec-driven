import type { ClaudeHandoffAuthority } from "./paired-handoff";
import type { ClaudeDecision } from "./paired-progress-entry";

type Scope = Parameters<ClaudeHandoffAuthority["authorize"]>[0];
export type StageB = ClaudeDecision<Scope>["stageB"];

