import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { sameSession } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef, SourceRef } from "../runtime/sessions";
import type { VerifyLease } from "../workspaces/coordination";
import { claudeSessionRef, writerIdentityProblem } from "./session-doc";

export interface BoardSession {
  own: SessionRef;
  sources: readonly SourceRef[];
  readClaudeInitiator?(): Result<{ binding?: SessionRef }>;
  verifyLease: VerifyLease;
}

export interface BoardBinding {
  boardSession?: BoardSession;
}

export function boardRefusal({ boardSession }: BoardBinding): string | undefined {
  if (!boardSession) return;
  if (boardSession.readClaudeInitiator) {
    if (boardSession.own.source.runtime !== "claude") return "unexpected Claude ancestry for board session";
    const observed = boardSession.readClaudeInitiator();
    if (!observed.ok) return observed.reason || "cannot verify initiating Claude session";
    if (!observed.value.binding || !sameSession(observed.value.binding, boardSession.own)) return "initiating board session changed";
  }
  const held = boardSession.verifyLease();
  if (!held.ok) return held.reason || "cannot verify board writer lease";
}

export function boardWriter(deps: BoardBinding & { env?: Env }): { ref?: SessionRef; problem?: string } {
  const { boardSession, env = {} } = deps;
  if (!boardSession) return { ref: claudeSessionRef(env), problem: writerIdentityProblem(env) };
  if (!env.CLAUDE_CODE_SESSION_ID && !env.CODEX_THREAD_ID && !boardSession.readClaudeInitiator) {
    return { problem: "missing native board session identity" };
  }
  const own = resolveIdentity({ env, binding: boardSession.own, sources: boardSession.sources });
  if (!own.ok) return { problem: own.reason };
  const problem = boardRefusal(deps);
  return problem ? { problem } : { ref: own.value };
}
