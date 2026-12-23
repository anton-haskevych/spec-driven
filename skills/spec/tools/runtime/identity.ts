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

const CODEX_ID = "codex-";

// How run files, claims and rows name a session: one token that is safe as an argument.
export function crewId(ref: SessionRef): string {
  return ref.source.runtime === "claude" ? ref.id : CODEX_ID + ref.id;
}

export function codexThread(id: string): string | undefined {
  return id.startsWith(CODEX_ID) ? id.slice(CODEX_ID.length) : undefined;
}

// The app a session runs in.
export const appOf = (id: string): RuntimeId => codexThread(id) === undefined ? "claude" : "codex";
