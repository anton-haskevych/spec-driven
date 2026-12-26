import { hostname } from "node:os";
import type { Result } from "../core/result";
import { eventsAfter } from "../hub/events";
import { read, type Hub } from "../hub/open";
import { droppedOf, savedEditsNews, type Dropped } from "./dropped-changes";
import { listenerIn, markHeard, seenBy, type ListenerRow, type Place } from "./listeners";
import type { Who } from "./news-rules";

export const NEWS_TAG = "spec-driven news:";

export interface News {
  listener: ListenerRow;
  // Absent: nothing that concerns the session happened.
  text?: string;
  // Call it once the session has the text. Until then the same news comes again, which does no harm.
  heard(): Result<void>;
}

// Undefined: this session follows no spec.
export async function newsOf(hub: Hub, session: string, now = Date.now(), host = hostname()): Promise<Result<News | undefined>> {
  const quick = read(hub, (db) => {
    const listener = listenerIn(db, session);
    return listener && { listener, seen: seenBy(db, hub.id, listener), dropped: [...droppedOf(db, listener.project, session), ...savedEditsNews(db, listener.project, session)] };
  });
  if (!quick.ok || !quick.value) return quick as Result<undefined>;
  const { listener, seen, dropped } = quick.value;
  const moved = seen.isRead && seen.knowsNeeds && seen.stamp !== listener.told?.stamp;
  if (!moved) return { ok: true, value: newsWith(hub, listener, [], undefined, dropped, now) };
  // Most steps end above, so only the others load what reads plans.
  const [{ newsFor }, { placeOf }] = await Promise.all([import("./news-rules"), import("./listen")]);
  return read(hub, (db) => {
    const { place, board } = placeOf(hub, db, listener), { told } = listener;
    const lines = told ? newsFor({ self: session, host, listener, heard: told.heard, now: board, who: whoSince(hub, listener.project, session, told) }) : [];
    return newsWith(hub, listener, lines, place, dropped, now);
  });
}

function newsWith(hub: Hub, listener: ListenerRow, lines: readonly string[], place: Place | undefined, dropped: readonly Dropped[], now: number): News {
  const all = [...dropped.map(({ text }) => text), ...lines];
  return {
    listener, ...(all.length && { text: `${NEWS_TAG} ${all.length === 1 ? all[0] : ["", ...all].join("\n- ")}` }),
    heard: () => place || dropped.length ? markHeard(hub, listener, place, dropped.map(({ seq }) => seq), now) : { ok: true, value: undefined },
  };
}

// Every version of the board is stored with an event that says who made it. After a rebuild, or when the old events are gone,
// nobody can be named.
function whoSince(hub: Hub, project: string, session: string, { hub: id, seq }: { hub: string; seq: number }): Who {
  const news = eventsAfter(hub, { hub: id, seq }, (event) => event.project === project && event.kind === "board-changed");
  if (!news.ok || news.value.reload) return () => undefined;
  const { events } = news.value;
  return (spec, phase) => {
    const about = events.filter((event) => event.spec === spec && event.phase === phase);
    return about.length ? { self: about.some(({ bySession }) => bySession === session), others: [...new Set(about.flatMap(({ bySession, person }) => bySession !== session && person ? [person] : []))] } : undefined;
  };
}
