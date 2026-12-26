import { hostname } from "node:os";
import type { Database } from "bun:sqlite";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { newestEvent } from "../hub/events";
import { read, type Hub } from "../hub/open";
import { tellHub } from "../workspaces/clone-hub";
import { boardNow } from "./board-now";
import { saveListener, seenBy, type ListenerRow, type Place } from "./listeners";
import type { Listener, Now } from "./news-rules";

export function placeOf(hub: Hub, db: Database, listener: Pick<ListenerRow, "project" | "spec" | "phase">): { place: Place; board: Now } {
  const board = boardNow(db, listener.project, listener), newest = newestEvent(hub);
  return { board, place: { heard: board.heard, stamp: seenBy(db, hub.id, listener).stamp, seq: newest.ok ? newest.value : 0 } };
}

// A session says what it works on. Whoever shows it a plan calls this before reading that plan: a change in between is then
// told twice instead of never.
export function listen(hub: Hub, project: string, session: string, listener: Listener, now = Date.now(), host = hostname()): Result<void> {
  const place = read(hub, (db) => seenBy(db, hub.id, { project, ...listener }).isRead ? placeOf(hub, db, { project, ...listener }).place : undefined);
  return place.ok ? saveListener(hub, { id: session, project, ...listener }, place.value, now, host) : place;
}

// For a command. News is a help, so a hub that can't be used stops nobody.
export function listenHere(git: Git, session: string | undefined, listener: Listener): void {
  if (session !== undefined) tellHub(git, (hub, project) => listen(hub, project, session, listener));
}
