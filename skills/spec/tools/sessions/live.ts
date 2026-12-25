import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { isRecord, numberField, stringField } from "../core/frontmatter";
import type { Result } from "../core/result";
import { parseJson } from "../core/json";
import { canonicalPath } from "../workspaces/list";
import { codexThread } from "../runtime/identity";
import type { NameSource, SessionStatus } from "../runtime/sessions";

export type { SessionStatus, NameSource } from "../runtime/sessions";

// The only reader of `<claudeHome>/sessions/*.json`, an undocumented Claude Code internal (ledger).
export interface LiveSession {
  controllerProblem?: string;
  pid?: number;
  sessionId: string;
  cwd: string;
  // "shell": the turn is over but a background shell still runs, e.g. a local stack left up for the next phase.
  status: SessionStatus;
  name?: string;
  nameSource?: NameSource;
  updatedAt: Date;
  // "startedAt": the file had no `updatedAt`, so the last status change is unknown.
  updatedFrom: "updatedAt" | "startedAt";
  procStart?: string;
  // Set on a tab sent to the background: the conversation goes on as this job (its session id starts with it).
  parkedJobId?: string;
  // The folder the session was launched in, where its project hooks run, wherever it works now; unset when unknown.
  startDir?: string;
}

export function defaultClaudeHome(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
}

// What Claude needs to be told to use that folder. Naming the usual one isn't the same to it as naming none.
export const claudeHomeEnv = (home: string) => ({ CLAUDE_CONFIG_DIR: home === defaultClaudeHome({}) ? undefined : home });

// Each pid's start time in every form this platform records it in.
export type ProcStarts = ((pids: readonly number[]) => ReadonlyMap<number, string | readonly string[]>) & { verify?: ProcessCheck };
export type StartDirs = (pids: readonly number[]) => ReadonlyMap<number, string>;
export interface ProcessSession extends LiveSession { pid: number; procStart: string; kind?: string; jobId?: string; waitingFor?: string }
export type ProcessCheck = (sessions: readonly ProcessSession[]) => Result<ProcessSession[]>;

export function parseSessionFile(text: string): ProcessSession | undefined {
  const data = parseJson(text);
  if (!isRecord(data)) return undefined;
  const pid = numberField(data, "pid");
  const sessionId = stringField(data, "sessionId");
  const cwd = stringField(data, "cwd");
  const procStart = stringField(data, "procStart");
  const updated = toDate(data.updatedAt);
  const updatedAt = updated ?? toDate(data.startedAt);
  if (pid === undefined || !sessionId || !cwd || !procStart || !updatedAt) return undefined;
  const name = stringField(data, "name");
  const kind = stringField(data, "kind");
  const jobId = stringField(data, "jobId");
  const nameSource = toNameSource(stringField(data, "nameSource"));
  const parkedJobId = stringField(data, "parkedJobId");
  const waitingFor = stringField(data, "waitingFor");
  return {
    pid,
    sessionId,
    cwd,
    ...(kind && { kind }),
    ...(jobId && { jobId }),
    ...(waitingFor && { waitingFor }),
    // A tab sent to the background keeps its process and this file, frozen at its last status; the
    // conversation goes on under a new session id, as the job with its own file.
    status: parkedJobId ? "idle" : toSessionStatus(stringField(data, "status")),
    ...(name ? { name } : {}),
    ...(nameSource ? { nameSource } : {}),
    updatedAt,
    updatedFrom: updated ? "updatedAt" : "startedAt",
    procStart,
    ...(parkedJobId ? { parkedJobId } : {}),
  };
}

// Claude's sessions. `own` is who asks: a Claude session that finds no folder here looks in the wrong place, a Codex one may
// be on a computer without Claude.
export function loadLiveSessions(claudeHome: string, procStarts: ProcStarts, own?: string): Result<LiveSession[]> {
  if (own !== undefined && codexThread(own) !== undefined && !existsSync(join(claudeHome, "sessions"))) return { ok: true, value: [] };
  return loadSessionProcesses(claudeHome, (sessions) => {
    if (procStarts.verify) {
      const verified = procStarts.verify(sessions);
      return verified.ok ? { ok: true, value: newestPerSession(verified.value) } : verified;
    }
    const starts = procStarts(sessions.map((session) => session.pid));
    const live = sessions.filter((session) => sameStart(starts.get(session.pid), session.procStart));
    return { ok: true, value: newestPerSession(live) };
  });
}

export function loadSessionProcesses(claudeHome: string, check: ProcessCheck, startDirs: StartDirs = () => new Map()): Result<ProcessSession[]> {
  try {
    const sessions = readSessions(join(claudeHome, "sessions"));
    if (!sessions.ok || !sessions.value.length) return sessions;
    const live = check(sessions.value);
    if (!live.ok) return live;
    const dirs = startDirs(live.value.map((session) => session.pid));
    return { ok: true, value: live.value.map((session) => withPaths(session, dirs.get(session.pid))) };
  } catch (cause) {
    return { ok: false, reason: cause instanceof Error ? cause.message : String(cause) };
  }
}

function readSessions(dir: string): Result<ProcessSession[]> {
  if (!existsSync(dir)) return { ok: false, reason: `no ${dir}` };
  const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  const sessions: ProcessSession[] = [];
  for (const file of files) {
    const read = readSession(join(dir, file));
    if (read === "unreadable") return { ok: false, reason: `unreadable session file ${file}` };
    if (read) sessions.push(read);
  }
  return { ok: true, value: sessions };
}

function withPaths(session: ProcessSession, startDir: string | undefined): ProcessSession {
  if (!isAbsolute(session.cwd) || (startDir !== undefined && !isAbsolute(startDir))) throw Error("relative session directory");
  return { ...session, cwd: canonicalPath(session.cwd), ...(startDir ? { startDir: canonicalPath(startDir) } : {}) };
}

// A file may be mid-write when read; it gets one retry. A file gone by then was a session ending.
export function readSession(path: string): ProcessSession | "unreadable" | undefined {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!existsSync(path)) return undefined;
    const parsed = parseSessionFile(readFileSync(path, "utf8"));
    if (parsed) return parsed;
  }
  return "unreadable";
}

export function sameStart(running: string | readonly string[] | undefined, recorded: string): boolean {
  const forms = running === undefined ? [] : typeof running === "string" ? [running] : running;
  return forms.some((form) => collapse(form) === collapse(recorded));
}

function collapse(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function newestPerSession(sessions: readonly ProcessSession[]): ProcessSession[] {
  const newest = new Map<string, ProcessSession>();
  for (const session of sessions) {
    const seen = newest.get(session.sessionId);
    if (!seen || session.updatedAt > seen.updatedAt) newest.set(session.sessionId, session);
  }
  return [...newest.values()];
}

// A value this reader doesn't know yet counts as busy: an unknown state never frees a tree.
function toSessionStatus(value: string | undefined): SessionStatus {
  return value === "idle" || value === "shell" ? value : "busy";
}

function toNameSource(value: string | undefined): NameSource | undefined {
  return value === "user" || value === "derived" ? value : undefined;
}

function toDate(value: unknown): Date | undefined {
  const date = typeof value === "number" ? new Date(value) : typeof value === "string" ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}
