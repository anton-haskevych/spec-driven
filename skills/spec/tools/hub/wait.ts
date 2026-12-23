import type { Result } from "../core/result";
import { eventsAfter, type Cursor, type News, type Wanted } from "./events";
import type { Hub } from "./open";

const CHECK_EVERY_MS = 200;

export interface WaitOptions {
  wanted?: Wanted;
  // Then it returns without events. `next` still moved past what was not wanted.
  timeoutMs?: number;
  everyMs?: number;
}

// Only sees what someone wrote. A crash writes nothing, so a caller that watches workers waits in short turns and looks itself.
export async function waitForEvents(hub: Hub, cursor: Cursor, options: WaitOptions = {}): Promise<Result<News>> {
  const { wanted, timeoutMs = Infinity, everyMs = CHECK_EVERY_MS } = options;
  const deadline = Date.now() + timeoutMs;
  for (let from = cursor; ;) {
    const news = eventsAfter(hub, from, wanted);
    if (!news.ok || news.value.reload || news.value.events.length) return news;
    const left = deadline - Date.now();
    if (left <= 0) return news;
    from = news.value.next;
    await Bun.sleep(Math.min(everyMs, left));
  }
}
