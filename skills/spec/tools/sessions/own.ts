import { sessionHost } from "../runtime/crew-host";
import { codexThread, crewId } from "../runtime/identity";
import type { Env } from "../core/env";
import { LOCAL_CODEX, type ClaudeSource, type SessionRef } from "../runtime/sessions";

// Only callers on the legacy Claude path may supply a bare ID.
export const CLAUDE_CODE_SOURCE: ClaudeSource = { runtime: "claude", key: "claude-code" };

export function legacyClaudeRef(id: string): SessionRef {
  return { source: CLAUDE_CODE_SOURCE, id };
}

// The session behind an id in a run file.
export function sessionRefOf(id: string): SessionRef {
  const thread = codexThread(id);
  return thread === undefined ? legacyClaudeRef(id) : { source: LOCAL_CODEX, id: thread };
}

export function ownSessionId(env: Env): string | undefined {
  const host = sessionHost();
  if (host) return env.CODEX_THREAD_ID === host.own.id && !env.CLAUDE_CODE_SESSION_ID ? crewId(host.own) : undefined;
  return env.CLAUDE_CODE_SESSION_ID || undefined;
}
