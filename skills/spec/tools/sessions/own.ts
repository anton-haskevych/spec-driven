import { codexThread, crewId } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { Env } from "../core/env";
import { LOCAL_CODEX, type ClaudeSource, type SessionRef } from "../runtime/sessions";

// Only callers on the legacy Claude path may supply a bare ID.
export const CLAUDE_CODE_SOURCE: ClaudeSource = { runtime: "claude", key: "claude-code" };

export function legacyClaudeRef(id: string): SessionRef {
  return { source: CLAUDE_CODE_SOURCE, id };
}

// The session behind an id in a crew's rows.
export function sessionRefOf(id: string): SessionRef {
  const thread = codexThread(id);
  return thread === undefined ? legacyClaudeRef(id) : { source: LOCAL_CODEX, id: thread };
}

// Who runs this command. Nobody when the environment names both apps.
export function ownSession(env: Env): SessionRef | undefined {
  const own = resolveIdentity({ env, sources: [CLAUDE_CODE_SOURCE, LOCAL_CODEX] });
  return own.ok ? own.value : undefined;
}

export function ownSessionId(env: Env): string | undefined {
  const own = ownSession(env);
  return own && crewId(own);
}

// Codex runs commands in a sandbox that may hide sessions of the other app, so one it doesn't list may still run.
export const mayMissSessions = (own: string | undefined): boolean => own !== undefined && codexThread(own) !== undefined;
