import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { loadSessionProcesses, type LiveSession, type StartDirs } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../../sessions/own";
import { verifySessionProcesses } from "../../sessions/proc-starts";
import { sessionKey } from "../identity";
import type { SessionReader } from "../read-sessions";
import type { SessionRef } from "../sessions";
import { claudeSessionReader } from "./sessions";

interface ClaudeDeps {
  claudeHome: string;
  runner: Runner;
  startDirs: StartDirs;
}

function initiatingProcess(sessions: readonly LiveSession[], runner: Runner): Result<LiveSession> {
  let pid = process.ppid;
  for (let depth = 0; depth < 12 && pid > 1; depth++) {
    const found = sessions.filter((session) => session.pid === pid);
    if (found.length === 1 && found[0] && !found[0].parkedJobId) return { ok: true, value: found[0] };
    if (found.length) break;
    const parent = runner.run(["ps", "-o", "ppid=", "-p", String(pid)], { timeoutMs: 500 });
    if (parent.code !== 0 || parent.stderr || !/^[1-9]\d*$/.test(parent.stdout.trim())) break;
    pid = Number(parent.stdout);
  }
  return { ok: false, reason: "cannot verify initiating Claude session in process ancestry" };
}

export interface ClaudeObservation {
  reader: SessionReader;
  binding?: SessionRef;
  startDirs: ReadonlyMap<string, string>;
}

export function managedClaude(deps: ClaudeDeps, initiating: boolean): Result<ClaudeObservation> {
  const { claudeHome, runner, startDirs } = deps;
  const live = loadSessionProcesses(claudeHome, verifySessionProcesses(runner), startDirs);
  if (!live.ok) return live;
  const dirs = new Map<string, string>();
  const ids = new Set<string>();
  for (const session of live.value) {
    const ref = legacyClaudeRef(session.sessionId);
    if (ids.has(ref.id) || ref.id !== ref.id.trim()) return { ok: false, reason: "ambiguous Claude session identity" };
    ids.add(ref.id);
    if (session.startDir) dirs.set(sessionKey(ref), session.startDir);
  }
  const reader = claudeSessionReader(CLAUDE_CODE_SOURCE, () => live);
  if (!initiating) return { ok: true, value: { reader, startDirs: dirs } };
  const own = initiatingProcess(live.value, runner);
  if (!own.ok) return own;
  return { ok: true, value: { reader, startDirs: dirs, binding: legacyClaudeRef(own.value.sessionId) } };
}
