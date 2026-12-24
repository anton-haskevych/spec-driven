import type { Liveness } from "../runtime/liveness";
import { LOCAL_CODEX } from "../runtime/sessions";
import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";
import type { Env } from "../core/env";
import { crewId, sameSession, sameSource } from "../runtime/identity";
import { sessionLabel } from "../sessions/label";
import { loadLiveSessions } from "../sessions/live";
import { CLAUDE_CODE_SOURCE, claudeSessionRef } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import type { Claim } from "./claim";
import { claimDocumentsHere } from "./on-this-computer";

export type HeldPhases = ReadonlyMap<string, string>;
export type HeldRead = HeldPhases | { ok: false; reason: string };

export interface HeldReaderDeps {
  runner: Runner;
  claudeHome: string;
  env: Env;
  // What is known about sessions the Claude session list cannot judge.
  evidence?(commonDir: string, claims: readonly Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">[]): Promise<ReadonlyMap<string, Liveness>>;
}

// The Claude session list can rule out a local Claude session, never another source. Without evidence that one holds.
export async function heldByOthers(projectDir: string, deps: HeldReaderDeps): Promise<HeldRead> {
  const git = gitAt(projectDir, deps.runner), common = gitCommonDir(git);
  if (!common.ok) return new Map();
  const own = claudeSessionRef(deps.env);
  const docs = claimDocumentsHere(git, CLAUDE_CODE_SOURCE);
  if (!docs.ok) return docs;
  const others = docs.value.map(({ claim }) => claim).filter(({ ref }) => !own || !sameSession(ref, own));
  if (others.length === 0) return new Map();
  const sessions = loadLiveSessions(deps.claudeHome, psProcStarts(deps.runner), undefined, "claude");
  const codex = others.filter(({ ref }) => sameSource(ref.source, LOCAL_CODEX)).map(claim => ({ ...claim, sessionId: crewId(claim.ref) }));
  const evidence = codex.length ? await deps.evidence?.(common.value, codex) : undefined;
  const held = others.filter(({ ref }) => {
    if (!sameSource(ref.source, CLAUDE_CODE_SOURCE)) return evidence?.get(crewId(ref))?.kind !== "ended";
    return !sessions.ok || sessions.value.some((session) => sameSession(legacyClaudeRef(session.sessionId), ref));
  });
  return new Map(held.map((claim) => [`${claim.spec}#${claim.phase}`, sessionLabel(claim.sessionName, claim.ref.id)]));
}
