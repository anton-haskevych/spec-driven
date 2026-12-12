import type { Env } from "../core/env";
import type { ClaudeSource, SessionRef } from "../runtime/sessions";

// Only callers on the legacy Claude path may supply a bare ID.
export const CLAUDE_CODE_SOURCE: ClaudeSource = { runtime: "claude", key: "claude-code" };

export function legacyClaudeRef(id: string): SessionRef {
  return { source: CLAUDE_CODE_SOURCE, id };
}

export function ownSessionId(env: Env): string | undefined {
  return env.CLAUDE_CODE_SESSION_ID || undefined;
}
