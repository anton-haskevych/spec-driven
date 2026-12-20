import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { Env } from "../core/env";
import { sameSession, sameSource } from "../runtime/identity";
import { sessionLabel } from "../sessions/label";
import { loadLiveSessions } from "../sessions/live";
import { CLAUDE_CODE_SOURCE, claudeSessionRef } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import { readClaimDocuments } from "./read-documents";
import { claimsDir } from "./store";

export type HeldPhases = ReadonlyMap<string, string>;
export type HeldRead = HeldPhases | { ok: false; reason: string };

export interface HeldReaderDeps {
  runner: Runner;
  claudeHome: string;
  env: Env;
}

// A Claude-only reader can rule out a local Claude session, never another source.
export function heldByOthers(projectDir: string, deps: HeldReaderDeps): HeldRead {
  const dir = claimsDir(gitAt(projectDir, deps.runner));
  if (!dir.ok) return new Map();
  const own = claudeSessionRef(deps.env);
  const docs = readClaimDocuments(dir.value, CLAUDE_CODE_SOURCE);
  if (!docs.ok) return docs;
  const others = docs.value.map(({ claim }) => claim).filter(({ ref }) => !own || !sameSession(ref, own));
  if (others.length === 0) return new Map();
  const sessions = loadLiveSessions(deps.claudeHome, psProcStarts(deps.runner), undefined, "claude");
  const held = others.filter(({ ref }) => !sessions.ok || !sameSource(ref.source, CLAUDE_CODE_SOURCE)
    || sessions.value.some((session) => sameSession(legacyClaudeRef(session.sessionId), ref)));
  return new Map(held.map((claim) => [`${claim.spec}#${claim.phase}`, sessionLabel(claim.sessionName, claim.ref.id)]));
}
