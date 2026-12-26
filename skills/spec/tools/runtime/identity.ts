import type { HostKey } from "./worker-host";
import type { RuntimeId, SessionRef, SourceRef } from "./sessions";

export function sourceKey(source: SourceRef): string {
  return JSON.stringify([source.runtime, source.key]);
}

export function sessionKey(ref: SessionRef): string {
  return JSON.stringify([ref.source.runtime, ref.source.key, ref.id]);
}

export function sameSource(first: SourceRef, second: SourceRef): boolean {
  return sourceKey(first) === sourceKey(second);
}

export function sameSession(first: SessionRef, second: SessionRef): boolean {
  return sessionKey(first) === sessionKey(second);
}

const CODEX_ID = "codex-", CLOUD_ID = "cloud-";

// How claims and rows name a session: one token that is safe as an argument.
export function crewId(ref: SessionRef): string {
  return ref.source.runtime === "claude" ? ref.id : CODEX_ID + ref.id;
}

export function codexThread(id: string): string | undefined {
  return id.startsWith(CODEX_ID) ? id.slice(CODEX_ID.length) : undefined;
}

// A cloud worker has this id from its admission to its end, whatever Claude calls its session. Its claim has the same.
export const cloudId = (worker: string): string => CLOUD_ID + worker.slice(0, 8);

// Which launch such an id names.
export const cloudLaunch = (id: string): string | undefined => id.startsWith(CLOUD_ID) ? id.slice(CLOUD_ID.length) : undefined;

// Whether Claude's list of sessions can say that this one is gone. It knows nobody in another app or on another machine.
export const isJudgedByClaudesList = (id: string): boolean => codexThread(id) === undefined && cloudLaunch(id) === undefined;

// The app a session runs in.
export const appOf = (id: string): RuntimeId => codexThread(id) === undefined ? "claude" : "codex";

export const APP_NAMES: Record<HostKey, string> = { claude: "Claude Code", codex: "Codex", "claude-cloud": "Claude Code (cloud)", "codex-cloud": "Codex Cloud" };

export function appName(ref: SessionRef) {
  const runtime = ref.source.runtime;
  return APP_NAMES[runtime === "claude" && cloudLaunch(ref.id) !== undefined ? "claude-cloud" : runtime];
}
